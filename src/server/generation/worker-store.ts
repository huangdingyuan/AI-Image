import { and, asc, eq, gt, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { ALLOWED_ASPECT_RATIOS, type AspectRatio } from "@/config/product";
import { db as defaultDb } from "@/server/db/client";
import { generationBatch, generationItem, outboxEvent, work } from "@/server/db/schema";
import type { Database, DbExecutor } from "@/server/db/types";
import { IN_PROGRESS_ITEM_STATUSES, recomputeBatchState } from "./status";
import { GENERATION_ITEM_REQUESTED_EVENT } from "./service";
import type {
  GenerationWorkerDatabase,
  GenerationWorkerItem,
  GenerationWorkerStatus,
  WorkerFailure,
} from "./processor";

function parseAspectRatio(value: string | null): AspectRatio {
  if (value && ALLOWED_ASPECT_RATIOS.includes(value as AspectRatio)) {
    return value as AspectRatio;
  }
  throw new Error("Generation request aspect ratio is invalid");
}

async function loadWorkerItem(
  executor: DbExecutor,
  itemId: string,
): Promise<GenerationWorkerItem | null> {
  const [row] = await executor
    .select({
      id: generationItem.id,
      batchId: generationItem.batchId,
      userId: generationItem.userId,
      providerTaskId: generationItem.providerTaskId,
      status: generationItem.status,
      attempts: generationItem.attempts,
      processingStartedAt: generationItem.processingStartedAt,
      prompt: generationBatch.prompt,
      templateSnapshot: generationBatch.templateSnapshot,
      aspectRatio: sql<string | null>`${outboxEvent.payload}->>'aspectRatio'`,
    })
    .from(generationItem)
    .innerJoin(generationBatch, eq(generationBatch.id, generationItem.batchId))
    .innerJoin(
      outboxEvent,
      and(
        eq(outboxEvent.eventName, GENERATION_ITEM_REQUESTED_EVENT),
        sql`${outboxEvent.payload}->>'itemId' = ${generationItem.id}::text`,
      ),
    )
    .where(eq(generationItem.id, itemId))
    .orderBy(asc(outboxEvent.createdAt), asc(outboxEvent.id))
    .limit(1);

  if (!row) return null;

  return {
    ...row,
    status: row.status as GenerationWorkerStatus,
    aspectRatio: parseAspectRatio(row.aspectRatio),
  };
}

export function createDatabaseGenerationWorkerStore(
  database: Database = defaultDb,
): GenerationWorkerDatabase {
  return {
    async getItem(itemId) {
      return loadWorkerItem(database, itemId);
    },

    async claimQueued(itemId, startedAt) {
      return database.transaction(async (tx) => {
        const [claimed] = await tx
          .update(generationItem)
          .set({
            status: "submitting",
            attempts: sql`${generationItem.attempts} + 1`,
            processingStartedAt: startedAt,
            errorCode: null,
            errorMessage: null,
            updatedAt: startedAt,
          })
          .where(and(eq(generationItem.id, itemId), eq(generationItem.status, "queued")))
          .returning({ id: generationItem.id });

        if (!claimed) return null;
        const item = await loadWorkerItem(tx, itemId);
        if (!item) throw new Error("Generation item not found");
        await recomputeBatchState(item.batchId, tx);
        return item;
      });
    },

    async resumeItem(itemId, now, deadlineCutoff) {
      return database.transaction(async (tx) => {
        const [resumed] = await tx
          .update(generationItem)
          .set({
            attempts: sql`${generationItem.attempts} + 1`,
            updatedAt: now,
          })
          .where(
            and(
              eq(generationItem.id, itemId),
              inArray(generationItem.status, [...IN_PROGRESS_ITEM_STATUSES]),
              isNotNull(generationItem.processingStartedAt),
              gt(generationItem.processingStartedAt, deadlineCutoff),
            ),
          )
          .returning({ id: generationItem.id });

        if (!resumed) return null;
        const item = await loadWorkerItem(tx, itemId);
        if (!item) throw new Error("Generation item not found");
        await recomputeBatchState(item.batchId, tx);
        return item;
      });
    },

    async saveProviderTask(itemId, taskId, now) {
      return database.transaction(async (tx) => {
        await tx
          .update(generationItem)
          .set({
            providerTaskId: taskId,
            status: sql`case
              when ${generationItem.status} = 'submitting' then 'processing'
              else ${generationItem.status}
            end`,
            updatedAt: now,
          })
          .where(
            and(
              eq(generationItem.id, itemId),
              inArray(generationItem.status, ["submitting", "processing", "finalizing"]),
              or(isNull(generationItem.providerTaskId), eq(generationItem.providerTaskId, taskId)),
            ),
          );

        const item = await loadWorkerItem(tx, itemId);
        if (!item) throw new Error("Generation item not found");
        return item;
      });
    },

    async setStatus(itemId, status, now) {
      return database.transaction(async (tx) => {
        const allowedStatuses =
          status === "processing" ? ["submitting", "processing"] : [...IN_PROGRESS_ITEM_STATUSES];
        await tx
          .update(generationItem)
          .set({ status, updatedAt: now })
          .where(
            and(eq(generationItem.id, itemId), inArray(generationItem.status, allowedStatuses)),
          );

        const item = await loadWorkerItem(tx, itemId);
        if (!item) throw new Error("Generation item not found");
        return item;
      });
    },

    async finalizeSuccess(itemId, workRecord, now) {
      return database.transaction(async (tx) => {
        const [item] = await tx
          .select({
            status: generationItem.status,
            batchId: generationItem.batchId,
          })
          .from(generationItem)
          .where(eq(generationItem.id, itemId))
          .limit(1)
          .for("update");

        if (!item) throw new Error("Generation item not found");
        if (item.status === "failed") return "failed";
        if (item.status === "succeeded") return "succeeded";

        await tx.insert(work).values(workRecord).onConflictDoNothing({ target: work.itemId });

        const [updated] = await tx
          .update(generationItem)
          .set({
            status: "succeeded",
            objectKey: workRecord.objectKey,
            errorCode: null,
            errorMessage: null,
            completedAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(generationItem.id, itemId),
              inArray(generationItem.status, [...IN_PROGRESS_ITEM_STATUSES]),
            ),
          )
          .returning({ id: generationItem.id });

        if (!updated) {
          const [latest] = await tx
            .select({ status: generationItem.status })
            .from(generationItem)
            .where(eq(generationItem.id, itemId))
            .limit(1);
          return latest?.status === "failed" ? "failed" : "succeeded";
        }

        await recomputeBatchState(item.batchId, tx);
        return "succeeded";
      });
    },

    async failItem(itemId, failure: WorkerFailure, now) {
      return database.transaction(async (tx) => {
        const [item] = await tx
          .select({ status: generationItem.status })
          .from(generationItem)
          .where(eq(generationItem.id, itemId))
          .limit(1)
          .for("update");

        if (!item) throw new Error("Generation item not found");
        if (item.status === "succeeded") return "succeeded";
        if (item.status === "failed") return "failed";

        await tx
          .update(generationItem)
          .set({
            status: "failed",
            errorCode: failure.code,
            errorMessage: failure.message,
            completedAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(generationItem.id, itemId),
              inArray(generationItem.status, ["queued", ...IN_PROGRESS_ITEM_STATUSES]),
            ),
          );

        return "failed";
      });
    },
  };
}
