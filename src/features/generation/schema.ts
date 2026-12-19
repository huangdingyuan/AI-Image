import { z } from "zod";
import { ALLOWED_ASPECT_RATIOS, PRODUCT_RULES, type AspectRatio } from "@/config/product";

export const generationDraftSchema = z.object({
  prompt: z.string().trim().min(1).max(PRODUCT_RULES.maxPromptLength),
  aspectRatio: z.enum(ALLOWED_ASPECT_RATIOS),
  count: z.number().int().min(1).max(PRODUCT_RULES.maxImagesPerBatch),
  templateId: z.uuid().nullable(),
});

export type GenerationDraft = z.infer<typeof generationDraftSchema>;

export type GenerationItemStatus =
  "queued" | "submitting" | "processing" | "finalizing" | "succeeded" | "failed";

export type GenerationBatchStatus =
  "queued" | "processing" | "completed" | "partially_failed" | "failed";

export const STANDARD_GENERATION_ERROR_CODES = [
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
] as const;

export type StandardGenerationErrorCode = (typeof STANDARD_GENERATION_ERROR_CODES)[number];

export const GENERATION_UI_ERROR_CODES = [
  ...STANDARD_GENERATION_ERROR_CODES,
  "unauthorized",
  "forbidden",
  "idempotency_conflict",
  "not_found",
  "network_error",
] as const;

export type GenerationUiErrorCode = (typeof GENERATION_UI_ERROR_CODES)[number];

const generationItemStatusSchema = z.enum([
  "queued",
  "submitting",
  "processing",
  "finalizing",
  "succeeded",
  "failed",
]);

const generationBatchStatusSchema = z.enum([
  "queued",
  "processing",
  "completed",
  "partially_failed",
  "failed",
]);

export type GenerationItemResponse = {
  itemId: string;
  status: GenerationItemStatus;
  errorCode: StandardGenerationErrorCode | null;
  workId: string | null;
};

export type GenerationBatchResponse = {
  batchId: string;
  status: GenerationBatchStatus;
  requestedCount: number;
  items: GenerationItemResponse[];
};

export type WorkspaceBatch = GenerationBatchResponse & {
  prompt: string;
  aspectRatio: AspectRatio;
  createdAt: string;
};

export type RecentWork = {
  id: string;
  prompt: string;
  createdAt: string;
  width: number;
  height: number;
};

const generationBatchResponseSchema = z.object({
  batchId: z.uuid(),
  status: generationBatchStatusSchema,
  requestedCount: z.number().int().min(1).max(PRODUCT_RULES.maxImagesPerBatch),
  items: z.array(
    z.object({
      itemId: z.uuid(),
      status: generationItemStatusSchema,
      errorCode: z.string().nullable().optional(),
      workId: z.uuid().nullable().optional(),
    }),
  ),
});

const generationResponseSchema = z.object({
  batchId: z.uuid(),
  itemIds: z.array(z.uuid()),
});

export const generationSubmissionSchema = z.object({
  prompt: z.string().trim().min(1).max(PRODUCT_RULES.maxPromptLength),
  aspectRatio: z.enum(ALLOWED_ASPECT_RATIOS),
  count: z.number().int().min(1).max(PRODUCT_RULES.maxImagesPerBatch),
  idempotencyKey: z.uuid(),
});

export type GenerationSubmission = z.infer<typeof generationSubmissionSchema>;

export const DEFAULT_GENERATION_DRAFT: GenerationDraft = {
  prompt: "",
  aspectRatio: "1:1" satisfies AspectRatio,
  count: 1,
  templateId: null,
};

export const GENERATION_DRAFT_STORAGE_KEY = "ai-image-generator:generation-draft:v1";

const UI_ERROR_CODE_SET = new Set<string>(GENERATION_UI_ERROR_CODES);
const STANDARD_ITEM_ERROR_CODE_SET = new Set<string>(STANDARD_GENERATION_ERROR_CODES);

export function normalizeGenerationErrorCode(value: unknown): GenerationUiErrorCode | null {
  if (value === null || value === undefined) return null;
  return typeof value === "string" && UI_ERROR_CODE_SET.has(value)
    ? (value as GenerationUiErrorCode)
    : "internal_error";
}

function normalizeItemErrorCode(value: unknown): StandardGenerationErrorCode {
  const normalized = normalizeGenerationErrorCode(value);
  return normalized && STANDARD_ITEM_ERROR_CODE_SET.has(normalized)
    ? (normalized as StandardGenerationErrorCode)
    : "internal_error";
}

export function saveGenerationDraft(storage: Pick<Storage, "setItem">, draft: GenerationDraft) {
  const parsed = generationDraftSchema.parse(draft);
  storage.setItem(GENERATION_DRAFT_STORAGE_KEY, JSON.stringify(parsed));
}

export function clearGenerationDraft(storage: Pick<Storage, "removeItem">) {
  storage.removeItem(GENERATION_DRAFT_STORAGE_KEY);
}

export function readGenerationDraft(
  storage: Pick<Storage, "getItem" | "removeItem">,
): GenerationDraft | null {
  const stored = storage.getItem(GENERATION_DRAFT_STORAGE_KEY);
  if (!stored) return null;

  try {
    const parsed = generationDraftSchema.safeParse(JSON.parse(stored));
    if (parsed.success) return parsed.data;
  } catch {
    // Invalid JSON is treated the same as an invalid draft.
  }

  clearGenerationDraft(storage);
  return null;
}

export function composeGenerationPrompt(
  draft: Pick<GenerationDraft, "prompt">,
  template: { promptPrefix: string } | null | undefined,
) {
  const prompt = draft.prompt.trim();
  const prefix = template?.promptPrefix.trim();
  return prefix ? `${prefix}\n${prompt}` : prompt;
}

export class GenerationRequestError extends Error {
  constructor(readonly code: GenerationUiErrorCode) {
    super(code);
    this.name = "GenerationRequestError";
  }
}

function errorCodeForStatus(status: number): GenerationUiErrorCode {
  if (status === 400) return "invalid_input";
  if (status === 401) return "unauthorized";
  if (status === 402) return "insufficient_credits";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "idempotency_conflict";
  if (status === 429) return "rate_limited";
  return "internal_error";
}

async function responseErrorCode(
  response: Pick<Response, "json" | "status">,
): Promise<GenerationUiErrorCode> {
  try {
    const body: unknown = await response.json();
    if (typeof body === "object" && body !== null && "error" in body) {
      const normalized = normalizeGenerationErrorCode((body as { error?: unknown }).error);
      if (normalized) return normalized;
    }
  } catch {
    // Return the HTTP-status fallback when the response is not JSON.
  }
  return errorCodeForStatus(response.status);
}

export async function requestGeneration(
  input: GenerationSubmission,
  fetchImpl: typeof fetch = fetch,
) {
  const parsedInput = generationSubmissionSchema.parse(input);
  let response: Response;

  try {
    response = await fetchImpl("/api/generations", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(parsedInput),
    });
  } catch {
    throw new GenerationRequestError("network_error");
  }

  if (!response.ok) {
    throw new GenerationRequestError(await responseErrorCode(response));
  }

  try {
    const parsed = generationResponseSchema.safeParse(await response.json());
    if (!parsed.success) throw new GenerationRequestError("internal_error");
    return parsed.data;
  } catch (error) {
    if (error instanceof GenerationRequestError) throw error;
    throw new GenerationRequestError("internal_error");
  }
}

export async function fetchGenerationBatch(
  batchId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<GenerationBatchResponse> {
  let response: Response;

  try {
    response = await fetchImpl(`/api/generations/${encodeURIComponent(batchId)}`, {
      headers: { accept: "application/json" },
    });
  } catch {
    throw new GenerationRequestError("network_error");
  }

  if (!response.ok) {
    throw new GenerationRequestError(await responseErrorCode(response));
  }

  try {
    const parsed = generationBatchResponseSchema.safeParse(await response.json());
    if (!parsed.success) throw new GenerationRequestError("internal_error");
    return {
      ...parsed.data,
      items: parsed.data.items.map((item) => ({
        itemId: item.itemId,
        status: item.status,
        errorCode:
          item.errorCode === null || item.errorCode === undefined
            ? null
            : normalizeItemErrorCode(item.errorCode),
        workId: item.workId ?? null,
      })),
    };
  } catch (error) {
    if (error instanceof GenerationRequestError) throw error;
    throw new GenerationRequestError("internal_error");
  }
}
