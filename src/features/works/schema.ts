import { z } from "zod";
import type { WorksHistoryResponse } from "./types";

const batchStatusSchema = z.enum([
  "queued",
  "processing",
  "completed",
  "partially_failed",
  "failed",
]);

const itemStatusSchema = z.enum([
  "queued",
  "submitting",
  "processing",
  "finalizing",
  "succeeded",
  "failed",
]);

const worksHistoryResponseSchema = z.object({
  batches: z.array(
    z.object({
      batchId: z.uuid(),
      status: batchStatusSchema,
      prompt: z.string(),
      requestedCount: z.number().int(),
      aspectRatio: z.enum(["1:1", "3:4", "4:3", "16:9", "9:16"]),
      createdAt: z.string(),
      completedAt: z.string().nullable(),
      items: z.array(
        z.object({
          itemId: z.uuid(),
          status: itemStatusSchema,
          errorCode: z.string().nullable(),
          refunded: z.boolean(),
          work: z
            .object({
              id: z.uuid(),
              width: z.number().int(),
              height: z.number().int(),
              mimeType: z.string(),
              sizeBytes: z.number().int(),
              createdAt: z.string(),
            })
            .nullable(),
        }),
      ),
    }),
  ),
  nextCursor: z.string().nullable(),
});

export function parseWorksHistoryResponse(value: unknown): WorksHistoryResponse {
  return worksHistoryResponseSchema.parse(value);
}

export async function worksErrorCode(response: Pick<Response, "json" | "status">) {
  try {
    const body: unknown = await response.json();
    if (
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof (body as { error?: unknown }).error === "string"
    ) {
      return (body as { error: string }).error;
    }
  } catch {
    // Fall back to the HTTP status when a response is not JSON.
  }
  if (response.status === 401) return "unauthorized";
  if (response.status === 403) return "forbidden";
  if (response.status === 404) return "not_found";
  return "generic";
}
