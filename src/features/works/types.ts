import type { AspectRatio } from "@/config/product";
import type { GenerationBatchStatus, GenerationItemStatus } from "@/features/generation/schema";

export type WorksHistoryWork = {
  id: string;
  width: number;
  height: number;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
};

export type WorksHistoryItem = {
  itemId: string;
  status: GenerationItemStatus;
  errorCode: string | null;
  refunded: boolean;
  work: WorksHistoryWork | null;
};

export type WorksHistoryBatch = {
  batchId: string;
  status: GenerationBatchStatus;
  prompt: string;
  requestedCount: number;
  aspectRatio: AspectRatio;
  createdAt: string;
  completedAt: string | null;
  items: WorksHistoryItem[];
};

export type WorksHistoryResponse = {
  batches: WorksHistoryBatch[];
  nextCursor: string | null;
};
