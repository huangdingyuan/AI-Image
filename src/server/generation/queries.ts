import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db/client";
import { generationBatch, generationItem, work } from "@/server/db/schema";
import { GenerationBatchNotFoundError } from "./errors";

const STANDARD_ITEM_ERROR_CODES = new Set([
  "invalid_input",
  "unverified_email",
  "insufficient_credits",
  "rate_limited",
  "provider_rejected",
  "provider_timeout",
  "provider_unavailable",
  "download_failed",
  "storage_failed",
  "internal_error",
]);

export function safeItemErrorCode(code: string | null) {
  if (code === null) return null;
  return STANDARD_ITEM_ERROR_CODES.has(code) ? code : "internal_error";
}

export async function getGenerationBatchForUser(userId: string, batchId: string) {
  if (!z.uuid().safeParse(batchId).success) {
    throw new GenerationBatchNotFoundError();
  }

  const [batch] = await db
    .select({
      id: generationBatch.id,
      status: generationBatch.status,
      requestedCount: generationBatch.requestedCount,
    })
    .from(generationBatch)
    .where(and(eq(generationBatch.id, batchId), eq(generationBatch.userId, userId)))
    .limit(1);
  if (!batch) {
    throw new GenerationBatchNotFoundError();
  }

  const items = await db
    .select({
      itemId: generationItem.id,
      status: generationItem.status,
      errorCode: generationItem.errorCode,
      workId: work.id,
    })
    .from(generationItem)
    .leftJoin(
      work,
      and(eq(work.itemId, generationItem.id), eq(work.userId, userId), isNull(work.deletedAt)),
    )
    .where(and(eq(generationItem.batchId, batch.id), eq(generationItem.userId, userId)))
    .orderBy(asc(generationItem.id));

  return {
    batchId: batch.id,
    status: batch.status,
    requestedCount: batch.requestedCount,
    items: items.map((item) => ({
      ...item,
      errorCode: safeItemErrorCode(item.errorCode),
    })),
  };
}
