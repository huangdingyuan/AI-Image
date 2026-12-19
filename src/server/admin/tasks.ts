import { asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db/client";
import { generationBatch, generationItem } from "@/server/db/schema";
import { safeItemErrorCode } from "@/server/generation/queries";
import { requireActiveAdmin } from "./access";

const taskStatuses = ["queued", "processing", "completed", "partially_failed", "failed"] as const;
const itemStatuses = [
  "queued",
  "submitting",
  "processing",
  "finalizing",
  "succeeded",
  "failed",
] as const;

const listAdminTasksSchema = z.object({
  status: z.enum(taskStatuses).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(25),
});

export type AdminTaskStatus = (typeof taskStatuses)[number];
export type ListAdminTasksInput = z.input<typeof listAdminTasksSchema>;

function emptyStatusCounts(): Record<(typeof itemStatuses)[number], number> {
  return {
    queued: 0,
    submitting: 0,
    processing: 0,
    finalizing: 0,
    succeeded: 0,
    failed: 0,
  };
}

export async function listAdminTasks(actorId: string, input: ListAdminTasksInput = {}) {
  await requireActiveAdmin(actorId);
  const parsed = listAdminTasksSchema.parse(input);
  const batches = await db
    .select({
      batchId: generationBatch.id,
      userId: generationBatch.userId,
      status: generationBatch.status,
      promptLength: sql<number>`char_length(${generationBatch.prompt})`,
      requestedCount: generationBatch.requestedCount,
      cost: generationBatch.cost,
      createdAt: generationBatch.createdAt,
      updatedAt: generationBatch.updatedAt,
      completedAt: generationBatch.completedAt,
    })
    .from(generationBatch)
    .where(parsed.status ? eq(generationBatch.status, parsed.status) : undefined)
    .orderBy(desc(generationBatch.createdAt), desc(generationBatch.id))
    .limit(parsed.pageSize + 1)
    .offset((parsed.page - 1) * parsed.pageSize);

  const hasMore = batches.length > parsed.pageSize;
  const pageBatches = hasMore ? batches.slice(0, parsed.pageSize) : batches;
  const batchIds = pageBatches.map((batch) => batch.batchId);
  const items =
    batchIds.length === 0
      ? []
      : await db
          .select({
            batchId: generationItem.batchId,
            status: generationItem.status,
            attempts: generationItem.attempts,
            errorCode: generationItem.errorCode,
            refundedAt: generationItem.refundedAt,
          })
          .from(generationItem)
          .where(inArray(generationItem.batchId, batchIds))
          .orderBy(asc(generationItem.id));

  const itemsByBatch = new Map<string, typeof items>();
  for (const item of items) {
    const current = itemsByBatch.get(item.batchId);
    if (current) current.push(item);
    else itemsByBatch.set(item.batchId, [item]);
  }

  return {
    tasks: pageBatches.map((batch) => {
      const batchItems = itemsByBatch.get(batch.batchId) ?? [];
      const itemStatusCounts = emptyStatusCounts();
      const errorCodes = new Set<string>();
      let retryCount = 0;
      let refundedCount = 0;
      let unrefundedFailedCount = 0;

      for (const item of batchItems) {
        if (itemStatuses.includes(item.status as (typeof itemStatuses)[number])) {
          itemStatusCounts[item.status as (typeof itemStatuses)[number]] += 1;
        }
        retryCount += Math.max(0, item.attempts - 1);
        const safeCode = safeItemErrorCode(item.errorCode);
        if (safeCode) errorCodes.add(safeCode);
        if (item.refundedAt) refundedCount += 1;
        if (item.status === "failed" && !item.refundedAt) unrefundedFailedCount += 1;
      }

      return {
        batchId: batch.batchId,
        userId: batch.userId,
        status: batch.status as AdminTaskStatus,
        promptLength: Number(batch.promptLength),
        requestedCount: batch.requestedCount,
        cost: batch.cost,
        itemStatusCounts,
        retryCount,
        refundedCount,
        unrefundedFailedCount,
        errorCodes: [...errorCodes].sort(),
        createdAt: batch.createdAt.toISOString(),
        updatedAt: batch.updatedAt.toISOString(),
        completedAt: batch.completedAt?.toISOString() ?? null,
      };
    }),
    page: parsed.page,
    pageSize: parsed.pageSize,
    hasMore,
  };
}
