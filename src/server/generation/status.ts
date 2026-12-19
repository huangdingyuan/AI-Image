import { and, eq, inArray, isNull, lte } from "drizzle-orm";
import { PRODUCT_RULES } from "@/config/product";
import { refundGenerationItem } from "@/server/credits/service";
import { db } from "@/server/db/client";
import { generationBatch, generationItem } from "@/server/db/schema";
import type { DbExecutor, DbTransaction } from "@/server/db/types";
import { dispatchPendingOutbox, type OutboxTransport } from "@/server/outbox/service";
import { GenerationBatchNotFoundError } from "./errors";

export const IN_PROGRESS_ITEM_STATUSES = ["submitting", "processing", "finalizing"] as const;

export type GenerationBatchStatus =
  "queued" | "processing" | "completed" | "partially_failed" | "failed";

export type ReconcileGenerationWorkDependencies = {
  transport?: OutboxTransport;
  now?: () => Date;
  pendingLimit?: number;
};

export type ReconcileGenerationWorkResult = {
  pending: number;
  timedOut: number;
  completed: number;
};

const TERMINAL_ITEM_STATUSES = ["succeeded", "failed"] as const;
const TERMINAL_BATCH_STATUSES = ["completed", "partially_failed", "failed"] as const;

function terminalBatchStatus(statuses: string[]): "completed" | "partially_failed" | "failed" {
  const hasSucceeded = statuses.includes("succeeded");
  const hasFailed = statuses.includes("failed");
  if (hasSucceeded && hasFailed) return "partially_failed";
  return hasFailed ? "failed" : "completed";
}

async function recomputeBatchStateInTransaction(
  tx: DbTransaction,
  batchId: string,
): Promise<GenerationBatchStatus> {
  const [batch] = await tx
    .select({ status: generationBatch.status })
    .from(generationBatch)
    .where(eq(generationBatch.id, batchId))
    .limit(1)
    .for("update");

  if (!batch) {
    throw new GenerationBatchNotFoundError();
  }

  if (TERMINAL_BATCH_STATUSES.includes(batch.status as (typeof TERMINAL_BATCH_STATUSES)[number])) {
    return batch.status as GenerationBatchStatus;
  }

  const items = await tx
    .select({ status: generationItem.status })
    .from(generationItem)
    .where(eq(generationItem.batchId, batchId));
  const statuses = items.map((item) => item.status);
  const now = new Date();
  const allTerminal =
    statuses.length > 0 &&
    statuses.every((status) =>
      TERMINAL_ITEM_STATUSES.includes(status as (typeof TERMINAL_ITEM_STATUSES)[number]),
    );

  if (allTerminal) {
    const status = terminalBatchStatus(statuses);
    await tx
      .update(generationBatch)
      .set({
        status,
        completedAt: now,
        updatedAt: now,
      })
      .where(eq(generationBatch.id, batchId));
    return status;
  }

  const hasStarted = statuses.some((status) =>
    IN_PROGRESS_ITEM_STATUSES.includes(status as (typeof IN_PROGRESS_ITEM_STATUSES)[number]),
  );
  const status: GenerationBatchStatus =
    hasStarted || batch.status === "processing" ? "processing" : "queued";

  if (status !== batch.status) {
    await tx
      .update(generationBatch)
      .set({ status, updatedAt: now })
      .where(eq(generationBatch.id, batchId));
  }

  return status;
}

export async function recomputeBatchState(
  batchId: string,
  executor?: DbExecutor,
): Promise<GenerationBatchStatus> {
  if (executor) {
    return recomputeBatchStateInTransaction(executor as DbTransaction, batchId);
  }
  return db.transaction((tx) => recomputeBatchStateInTransaction(tx, batchId));
}

async function expireStaleItem(itemId: string, now: Date, cutoff: Date): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [item] = await tx
      .select({
        status: generationItem.status,
        processingStartedAt: generationItem.processingStartedAt,
      })
      .from(generationItem)
      .where(eq(generationItem.id, itemId))
      .limit(1)
      .for("update");

    if (
      !item ||
      !IN_PROGRESS_ITEM_STATUSES.includes(
        item.status as (typeof IN_PROGRESS_ITEM_STATUSES)[number],
      ) ||
      !item.processingStartedAt ||
      item.processingStartedAt > cutoff
    ) {
      return false;
    }

    const [failed] = await tx
      .update(generationItem)
      .set({
        status: "failed",
        errorCode: "provider_timeout",
        errorMessage: "Image generation timed out",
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

    if (!failed) return false;
    await refundGenerationItem(tx, itemId);
    return true;
  });
}

async function refundUnrecordedFailure(itemId: string) {
  await db.transaction(async (tx) => {
    const [item] = await tx
      .select({
        status: generationItem.status,
        refundedAt: generationItem.refundedAt,
      })
      .from(generationItem)
      .where(eq(generationItem.id, itemId))
      .limit(1)
      .for("update");
    if (item?.status !== "failed" || item.refundedAt !== null) return;
    await refundGenerationItem(tx, itemId);
  });
}

export async function reconcileGenerationWork(
  deps: ReconcileGenerationWorkDependencies = {},
): Promise<ReconcileGenerationWorkResult> {
  const now = deps.now ?? (() => new Date());
  const currentTime = now();
  const dispatched = await dispatchPendingOutbox(deps.pendingLimit ?? 100, {
    transport: deps.transport,
    now,
  });

  const cutoff = new Date(currentTime.getTime() - PRODUCT_RULES.maxProviderMinutes * 60 * 1000);
  const staleItems = await db
    .select({ id: generationItem.id })
    .from(generationItem)
    .where(
      and(
        inArray(generationItem.status, [...IN_PROGRESS_ITEM_STATUSES]),
        lte(generationItem.processingStartedAt, cutoff),
      ),
    );

  let timedOut = 0;
  for (const item of staleItems) {
    if (await expireStaleItem(item.id, currentTime, cutoff)) {
      timedOut += 1;
    }
  }

  const unrefunded = await db
    .select({ id: generationItem.id })
    .from(generationItem)
    .where(and(eq(generationItem.status, "failed"), isNull(generationItem.refundedAt)));
  for (const item of unrefunded) {
    await refundUnrecordedFailure(item.id);
  }

  const nonterminalBatches = await db
    .select({ id: generationBatch.id })
    .from(generationBatch)
    .where(inArray(generationBatch.status, ["queued", "processing"]));
  let completed = 0;
  for (const batch of nonterminalBatches) {
    const items = await db
      .select({ status: generationItem.status })
      .from(generationItem)
      .where(eq(generationItem.batchId, batch.id));
    if (
      items.length > 0 &&
      items.every((item) =>
        TERMINAL_ITEM_STATUSES.includes(item.status as (typeof TERMINAL_ITEM_STATUSES)[number]),
      )
    ) {
      const status = await recomputeBatchState(batch.id);
      if (TERMINAL_BATCH_STATUSES.includes(status as (typeof TERMINAL_BATCH_STATUSES)[number])) {
        completed += 1;
      }
    }
  }

  return {
    pending: dispatched.delivered + dispatched.failed,
    timedOut,
    completed,
  };
}
