import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { ALLOWED_ASPECT_RATIOS, type AspectRatio } from "@/config/product";
import type { GenerationBatchStatus, GenerationItemStatus } from "@/features/generation/schema";
import type { WorksHistoryResponse } from "@/features/works/types";
import { db } from "@/server/db/client";
import { generationBatch, generationItem, outboxEvent, work } from "@/server/db/schema";
import { safeItemErrorCode } from "@/server/generation/queries";
import { createObjectStorage } from "@/server/storage/factory";
import {
  StorageObjectNotFoundError,
  type ObjectStorage,
  type StoredObject,
} from "@/server/storage/types";

const BATCH_STATUSES = [
  "queued",
  "processing",
  "completed",
  "partially_failed",
  "failed",
] as const satisfies readonly GenerationBatchStatus[];

const LIST_FILTER_STATUSES = [...BATCH_STATUSES, "active"] as const;
const CURSOR_FILTER_STATUSES = ["all", ...LIST_FILTER_STATUSES] as const;
type CursorFilterStatus = (typeof CURSOR_FILTER_STATUSES)[number];

const listWorksInputSchema = z.object({
  cursor: z.string().trim().min(1).nullable().optional(),
  status: z.enum(LIST_FILTER_STATUSES).optional(),
  limit: z.number().int().min(1).max(50).default(20),
});

const cursorSchema = z.object({
  createdAt: z.string().datetime(),
  id: z.uuid(),
  filter: z.enum(CURSOR_FILTER_STATUSES),
});

export type WorksAccessErrorCode = "FORBIDDEN" | "WORK_UNAVAILABLE" | "INVALID_QUERY";

export class WorksAccessError extends Error {
  constructor(
    readonly code: WorksAccessErrorCode,
    message = code,
  ) {
    super(message);
    this.name = "WorksAccessError";
  }
}

export type ListWorksOptions = {
  cursor?: string | null;
  status?: GenerationBatchStatus | "active";
  limit?: number;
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

function encodeCursor(batch: { createdAt: Date; id: string }, filter: CursorFilterStatus) {
  return Buffer.from(
    JSON.stringify({
      createdAt: batch.createdAt.toISOString(),
      id: batch.id,
      filter,
    }),
    "utf8",
  ).toString("base64url");
}

function decodeCursor(cursor: string | null | undefined, expectedFilter: CursorFilterStatus) {
  if (!cursor) return null;
  try {
    const decoded = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    const parsed = cursorSchema.parse(decoded);
    if (parsed.filter !== expectedFilter) {
      throw new Error("Cursor filter mismatch");
    }
    return parsed;
  } catch {
    throw new WorksAccessError("INVALID_QUERY", "INVALID_QUERY");
  }
}

function workNotFound() {
  return new WorksAccessError("WORK_UNAVAILABLE", "WORK_UNAVAILABLE");
}

function forbidden() {
  return new WorksAccessError("FORBIDDEN", "FORBIDDEN");
}

export async function listWorksForUser(
  userId: string,
  options: ListWorksOptions = {},
): Promise<WorksHistoryResponse> {
  const parsed = listWorksInputSchema.parse(options);
  const filterStatus: CursorFilterStatus = parsed.status ?? "all";
  const decodedCursor = decodeCursor(parsed.cursor, filterStatus);
  const cursorDate = decodedCursor ? new Date(decodedCursor.createdAt) : null;

  const filters = [
    eq(generationBatch.userId, userId),
    parsed.status === "active"
      ? inArray(generationBatch.status, ["queued", "processing"])
      : parsed.status
        ? eq(generationBatch.status, parsed.status)
        : undefined,
    decodedCursor && cursorDate
      ? or(
          lt(generationBatch.createdAt, cursorDate),
          and(eq(generationBatch.createdAt, cursorDate), lt(generationBatch.id, decodedCursor.id)),
        )
      : undefined,
  ];

  const batchRows = await db
    .select({
      id: generationBatch.id,
      status: generationBatch.status,
      prompt: generationBatch.prompt,
      requestedCount: generationBatch.requestedCount,
      createdAt: generationBatch.createdAt,
      completedAt: generationBatch.completedAt,
    })
    .from(generationBatch)
    .where(and(...filters))
    .orderBy(desc(generationBatch.createdAt), desc(generationBatch.id))
    .limit(parsed.limit + 1);

  const hasMore = batchRows.length > parsed.limit;
  const visibleBatches = batchRows.slice(0, parsed.limit);
  const batchIds = visibleBatches.map((batch) => batch.id);

  const [itemRows, aspectRows] = batchIds.length
    ? await Promise.all([
        db
          .select({
            batchId: generationItem.batchId,
            itemId: generationItem.id,
            status: generationItem.status,
            errorCode: generationItem.errorCode,
            refundedAt: generationItem.refundedAt,
            workId: work.id,
            width: work.width,
            height: work.height,
            mimeType: work.mimeType,
            sizeBytes: work.sizeBytes,
            workCreatedAt: work.createdAt,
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
          .orderBy(asc(generationItem.createdAt), asc(generationItem.id)),
        db
          .select({ payload: outboxEvent.payload })
          .from(outboxEvent)
          .where(inArray(sql<string>`${outboxEvent.payload}->>'batchId'`, batchIds)),
      ])
    : [[], []];

  const ratioByBatch = new Map<string, AspectRatio>();
  for (const row of aspectRows) {
    const batchId =
      typeof row.payload === "object" &&
      row.payload !== null &&
      "batchId" in row.payload &&
      typeof (row.payload as { batchId?: unknown }).batchId === "string"
        ? (row.payload as { batchId: string }).batchId
        : null;
    const ratio = readAspectRatio(row.payload);
    if (batchId && ratio && batchIds.includes(batchId) && !ratioByBatch.has(batchId)) {
      ratioByBatch.set(batchId, ratio);
    }
  }

  const itemsByBatch = new Map<string, WorksHistoryResponse["batches"][number]["items"]>();
  for (const item of itemRows) {
    const existing = itemsByBatch.get(item.batchId) ?? [];
    existing.push({
      itemId: item.itemId,
      status: item.status as GenerationItemStatus,
      errorCode: safeItemErrorCode(item.errorCode),
      refunded: item.refundedAt !== null,
      work:
        item.workId &&
        item.width &&
        item.height &&
        item.mimeType &&
        item.sizeBytes &&
        item.workCreatedAt
          ? {
              id: item.workId,
              width: item.width,
              height: item.height,
              mimeType: item.mimeType,
              sizeBytes: item.sizeBytes,
              createdAt: item.workCreatedAt.toISOString(),
            }
          : null,
    });
    itemsByBatch.set(item.batchId, existing);
  }

  return {
    batches: visibleBatches.map((batch) => ({
      batchId: batch.id,
      status: batch.status as GenerationBatchStatus,
      prompt: batch.prompt,
      requestedCount: batch.requestedCount,
      aspectRatio: ratioByBatch.get(batch.id) ?? "1:1",
      createdAt: batch.createdAt.toISOString(),
      completedAt: batch.completedAt?.toISOString() ?? null,
      items: itemsByBatch.get(batch.id) ?? [],
    })),
    nextCursor: hasMore
      ? encodeCursor(visibleBatches[visibleBatches.length - 1]!, filterStatus)
      : null,
  };
}

type WorkRecord = {
  id: string;
  userId: string;
  objectKey: string;
  mimeType: string;
  deletedAt: Date | null;
};

async function findWorkById(workId: string): Promise<WorkRecord | null> {
  if (!z.uuid().safeParse(workId).success) return null;
  const [row] = await db
    .select({
      id: work.id,
      userId: work.userId,
      objectKey: work.objectKey,
      mimeType: work.mimeType,
      deletedAt: work.deletedAt,
    })
    .from(work)
    .where(eq(work.id, workId))
    .limit(1);
  return row ?? null;
}

export async function getWorkForUser(userId: string, workId: string): Promise<WorkRecord> {
  const row = await findWorkById(workId);
  if (!row) throw workNotFound();
  if (row.userId !== userId) throw forbidden();
  if (row.deletedAt !== null) throw workNotFound();
  return row;
}

export async function deleteWorkForUser(
  userId: string,
  workId: string,
): Promise<{ id: string; deleted: true }> {
  const row = await findWorkById(workId);
  if (!row) throw workNotFound();
  if (row.userId !== userId) throw forbidden();
  if (row.deletedAt !== null) return { id: row.id, deleted: true };

  const now = new Date();
  const [updated] = await db
    .update(work)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(work.id, workId), eq(work.userId, userId), isNull(work.deletedAt)))
    .returning({ id: work.id });
  if (!updated) return { id: row.id, deleted: true };
  return { id: updated.id, deleted: true };
}

export async function getWorkObjectForUser(
  userId: string,
  workId: string,
  storage: ObjectStorage = createObjectStorage(),
): Promise<{ work: WorkRecord; object: StoredObject }> {
  const ownedWork = await getWorkForUser(userId, workId);
  try {
    const object = await storage.getObject(ownedWork.objectKey, "private");
    return { work: ownedWork, object };
  } catch (error) {
    if (error instanceof StorageObjectNotFoundError) throw workNotFound();
    throw error;
  }
}

export async function getWorkDownloadUrlForUser(
  userId: string,
  workId: string,
  storage: ObjectStorage = createObjectStorage(),
): Promise<string> {
  const ownedWork = await getWorkForUser(userId, workId);
  try {
    return await storage.getSignedUrl(ownedWork.objectKey, "private");
  } catch (error) {
    if (error instanceof StorageObjectNotFoundError) throw workNotFound();
    throw error;
  }
}
