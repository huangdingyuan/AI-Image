import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { ALLOWED_ASPECT_RATIOS, type AspectRatio } from "@/config/product";
import type {
  GenerationItemResponse,
  RecentWork,
  WorkspaceBatch,
} from "@/features/generation/schema";
import { db } from "@/server/db/client";
import {
  creditWallet,
  generationBatch,
  generationItem,
  outboxEvent,
  work,
} from "@/server/db/schema";
import { safeItemErrorCode } from "@/server/generation/queries";

export type WorkspaceHydration = {
  credits: number | null;
  activeBatches: WorkspaceBatch[];
  recentWorks: RecentWork[];
};

function readAspectRatio(payload: unknown): AspectRatio | undefined {
  if (typeof payload !== "object" || payload === null || !("aspectRatio" in payload)) {
    return undefined;
  }
  const value = (payload as { aspectRatio?: unknown }).aspectRatio;
  return typeof value === "string" && ALLOWED_ASPECT_RATIOS.includes(value as AspectRatio)
    ? (value as AspectRatio)
    : undefined;
}

export async function getWorkspaceHydrationForUser(userId: string): Promise<WorkspaceHydration> {
  const [walletRows, batchRows, recentWorkRows] = await Promise.all([
    db
      .select({ balance: creditWallet.balance })
      .from(creditWallet)
      .where(eq(creditWallet.userId, userId))
      .limit(1),
    db
      .select({
        id: generationBatch.id,
        prompt: generationBatch.prompt,
        status: generationBatch.status,
        requestedCount: generationBatch.requestedCount,
        createdAt: generationBatch.createdAt,
      })
      .from(generationBatch)
      .where(
        and(
          eq(generationBatch.userId, userId),
          inArray(generationBatch.status, ["queued", "processing"]),
        ),
      )
      .orderBy(desc(generationBatch.createdAt), desc(generationBatch.id))
      .limit(2),
    db
      .select({
        id: work.id,
        prompt: work.prompt,
        createdAt: work.createdAt,
        width: work.width,
        height: work.height,
      })
      .from(work)
      .where(and(eq(work.userId, userId), isNull(work.deletedAt)))
      .orderBy(desc(work.createdAt), desc(work.id))
      .limit(12),
  ]);

  const batchIds = batchRows.map((batch) => batch.id);
  const [itemRows, outboxRows] = batchIds.length
    ? await Promise.all([
        db
          .select({
            batchId: generationItem.batchId,
            itemId: generationItem.id,
            status: generationItem.status,
            errorCode: generationItem.errorCode,
            workId: work.id,
          })
          .from(generationItem)
          .leftJoin(
            work,
            and(
              eq(work.itemId, generationItem.id),
              eq(work.userId, userId),
              isNull(work.deletedAt),
            ),
          )
          .where(and(eq(generationItem.userId, userId), inArray(generationItem.batchId, batchIds)))
          .orderBy(asc(generationItem.id)),
        db
          .select({ payload: outboxEvent.payload })
          .from(outboxEvent)
          .where(inArray(sql<string>`${outboxEvent.payload}->>'batchId'`, batchIds)),
      ])
    : [[], []];

  const aspectRatioByBatch = new Map<string, AspectRatio>();
  for (const row of outboxRows) {
    const ratio = readAspectRatio(row.payload);
    const batchId =
      typeof row.payload === "object" &&
      row.payload !== null &&
      "batchId" in row.payload &&
      typeof (row.payload as { batchId?: unknown }).batchId === "string"
        ? (row.payload as { batchId: string }).batchId
        : null;
    if (batchId && ratio && !aspectRatioByBatch.has(batchId)) {
      aspectRatioByBatch.set(batchId, ratio);
    }
  }

  const itemsByBatch = new Map<string, GenerationItemResponse[]>();
  for (const item of itemRows) {
    const normalizedItem: GenerationItemResponse = {
      itemId: item.itemId,
      status: item.status as GenerationItemResponse["status"],
      errorCode: safeItemErrorCode(item.errorCode) as GenerationItemResponse["errorCode"],
      workId: item.workId,
    };
    const batchItems = itemsByBatch.get(item.batchId) ?? [];
    batchItems.push(normalizedItem);
    itemsByBatch.set(item.batchId, batchItems);
  }

  return {
    credits: walletRows[0]?.balance ?? null,
    activeBatches: batchRows.map((batch) => ({
      batchId: batch.id,
      status: batch.status as WorkspaceBatch["status"],
      requestedCount: batch.requestedCount,
      prompt: batch.prompt,
      aspectRatio: aspectRatioByBatch.get(batch.id) ?? "1:1",
      createdAt: batch.createdAt.toISOString(),
      items: itemsByBatch.get(batch.id) ?? [],
    })),
    recentWorks: recentWorkRows.map((recentWork) => ({
      ...recentWork,
      createdAt: recentWork.createdAt.toISOString(),
    })),
  };
}
