import { PRODUCT_RULES, type AspectRatio } from "@/config/product";
import { refundGenerationItem } from "@/server/credits/service";
import { db as defaultDb } from "@/server/db/client";
import { createImageProvider } from "@/server/providers/factory";
import {
  ProviderError,
  type ImageProvider,
  type ProviderTaskStatus,
} from "@/server/providers/types";
import { createObjectStorage } from "@/server/storage/factory";
import {
  ImageValidationError,
  validateGeneratedImage,
  type ValidatedImage,
} from "@/server/storage/image-validation";
import { StorageValidationError, type ObjectStorage } from "@/server/storage/types";
import { downloadImage, IMAGE_DOWNLOAD_TIMEOUT_MS } from "./image-download";
import { PermanentGenerationError, RetryableGenerationError } from "./worker-errors";
import { createDatabaseGenerationWorkerStore } from "./worker-store";

export { IMAGE_DOWNLOAD_TIMEOUT_MS } from "./image-download";
export { RetryableGenerationError } from "./worker-errors";
export { createDatabaseGenerationWorkerStore } from "./worker-store";

export const GENERATION_DEADLINE_MS = PRODUCT_RULES.maxProviderMinutes * 60 * 1000;
const DEFAULT_POLL_INTERVAL_MS = 5_000;

export type GenerationWorkerStatus =
  "queued" | "submitting" | "processing" | "finalizing" | "succeeded" | "failed";

export type GenerationWorkerItem = {
  id: string;
  batchId: string;
  userId: string;
  providerTaskId: string | null;
  status: GenerationWorkerStatus;
  attempts: number;
  processingStartedAt: Date | null;
  prompt: string;
  templateSnapshot: unknown;
  aspectRatio: AspectRatio;
};

export type WorkerFailure = {
  code: string;
  message: string;
};

export type WorkerWork = {
  userId: string;
  itemId: string;
  objectKey: string;
  prompt: string;
  templateSnapshot: unknown;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
};

export interface GenerationWorkerDatabase {
  getItem(itemId: string): Promise<GenerationWorkerItem | null>;
  claimQueued(itemId: string, startedAt: Date): Promise<GenerationWorkerItem | null>;
  resumeItem(itemId: string, now: Date, deadlineCutoff: Date): Promise<GenerationWorkerItem | null>;
  saveProviderTask(itemId: string, taskId: string, now: Date): Promise<GenerationWorkerItem>;
  setStatus(
    itemId: string,
    status: "processing" | "finalizing",
    now: Date,
  ): Promise<GenerationWorkerItem>;
  finalizeSuccess(itemId: string, work: WorkerWork, now: Date): Promise<"succeeded" | "failed">;
  failItem(itemId: string, failure: WorkerFailure, now: Date): Promise<"failed" | "succeeded">;
}

export type GenerationProcessorDependencies = {
  provider: ImageProvider;
  storage: ObjectStorage;
  database: GenerationWorkerDatabase;
  credits: {
    refundGenerationItem(itemId: string): Promise<"refunded" | "already_refunded">;
  };
  fetchImpl?: typeof fetch;
  now?: () => Date;
  sleep?: (milliseconds: number) => Promise<void>;
  pollIntervalMs?: number;
  downloadTimeoutMs?: number;
  validateImage?: typeof validateGeneratedImage;
};

type WorkerResult = "succeeded" | "failed";

const inFlightItems = new Map<string, Promise<WorkerResult>>();

function defaultSleep(milliseconds: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

function retryableProviderCode(code: string) {
  return code === "provider_timeout" ? "provider_timeout" : "provider_unavailable";
}

function providerError(error: unknown): never {
  if (error instanceof ProviderError) {
    if (error.retryable) {
      throw new RetryableGenerationError(retryableProviderCode(error.code));
    }
    throw new PermanentGenerationError("provider_rejected");
  }

  throw new RetryableGenerationError("provider_unavailable");
}

function providerStateFailure(error: Extract<ProviderTaskStatus, { state: "failed" }>): never {
  if (error.retryable) {
    throw new RetryableGenerationError(retryableProviderCode(error.code));
  }
  throw new PermanentGenerationError("provider_rejected");
}

function expireFailure() {
  return new PermanentGenerationError("provider_timeout");
}

function assertBeforeDeadline(item: GenerationWorkerItem, now: Date) {
  if (
    !item.processingStartedAt ||
    now.getTime() - item.processingStartedAt.getTime() >= GENERATION_DEADLINE_MS
  ) {
    throw expireFailure();
  }
}

async function validateImage(
  buffer: Buffer,
  declaredType: string | null,
  validator: typeof validateGeneratedImage,
): Promise<ValidatedImage> {
  try {
    return await validator(buffer, declaredType);
  } catch (error) {
    if (error instanceof ImageValidationError) {
      throw new PermanentGenerationError("invalid_image");
    }
    throw error;
  }
}

function objectKeyFor(item: GenerationWorkerItem, image: ValidatedImage) {
  return `works/${item.userId}/${item.id}.${image.extension}`;
}

async function storeImage(
  deps: GenerationProcessorDependencies,
  item: GenerationWorkerItem,
  image: ValidatedImage,
  bytes: Buffer,
) {
  const objectKey = objectKeyFor(item, image);
  try {
    await deps.storage.putPrivate({
      key: objectKey,
      body: bytes,
      contentType: image.contentType,
      contentLength: image.byteLength,
    });
  } catch (error) {
    if (error instanceof StorageValidationError) {
      throw new PermanentGenerationError("storage_failed");
    }
    throw new RetryableGenerationError("storage_failed");
  }

  return {
    userId: item.userId,
    itemId: item.id,
    objectKey,
    prompt: item.prompt,
    templateSnapshot: item.templateSnapshot,
    mimeType: image.contentType,
    width: image.width,
    height: image.height,
    sizeBytes: image.byteLength,
  } satisfies WorkerWork;
}

async function refundFailedItem(
  deps: GenerationProcessorDependencies,
  itemId: string,
): Promise<"failed"> {
  await deps.credits.refundGenerationItem(itemId);
  return "failed";
}

async function terminalResult(
  deps: GenerationProcessorDependencies,
  item: GenerationWorkerItem,
): Promise<WorkerResult> {
  if (item.status === "succeeded") return "succeeded";
  if (item.status === "failed") return refundFailedItem(deps, item.id);
  throw new Error("Item is not terminal");
}

async function persistFailure(
  deps: GenerationProcessorDependencies,
  itemId: string,
  error: PermanentGenerationError,
  now: () => Date,
): Promise<WorkerResult> {
  const status = await deps.database.failItem(
    itemId,
    { code: error.code, message: error.message },
    now(),
  );
  if (status === "failed") {
    return refundFailedItem(deps, itemId);
  }
  return status;
}

async function claimOrResume(
  deps: GenerationProcessorDependencies,
  itemId: string,
  now: () => Date,
) {
  const current = await deps.database.getItem(itemId);
  if (!current) {
    throw new Error("Generation item not found");
  }
  if (current.status === "succeeded" || current.status === "failed") {
    return { kind: "terminal" as const, result: await terminalResult(deps, current) };
  }

  if (current.status === "queued") {
    const claimed = await deps.database.claimQueued(itemId, now());
    if (!claimed) {
      const latest = await deps.database.getItem(itemId);
      if (!latest) throw new Error("Generation item not found");
      if (latest.status === "succeeded" || latest.status === "failed") {
        return { kind: "terminal" as const, result: await terminalResult(deps, latest) };
      }
      throw new RetryableGenerationError(
        "internal_error",
        "Generation item is already in progress",
      );
    }
    return { kind: "active" as const, item: claimed };
  }

  const currentTime = now();
  const cutoff = new Date(currentTime.getTime() - GENERATION_DEADLINE_MS);
  const resumed = await deps.database.resumeItem(itemId, currentTime, cutoff);
  if (!resumed) {
    const latest = await deps.database.getItem(itemId);
    if (!latest) throw new Error("Generation item not found");
    if (latest.status === "succeeded" || latest.status === "failed") {
      return { kind: "terminal" as const, result: await terminalResult(deps, latest) };
    }
    throw expireFailure();
  }

  return { kind: "active" as const, item: resumed };
}

async function submitTask(
  deps: GenerationProcessorDependencies,
  item: GenerationWorkerItem,
  now: () => Date,
) {
  if (item.providerTaskId) return item;

  let result: { taskId: string };
  try {
    result = await deps.provider.submit({
      prompt: item.prompt,
      aspectRatio: item.aspectRatio,
    });
  } catch (error) {
    providerError(error);
  }

  return deps.database.saveProviderTask(item.id, result.taskId, now());
}

async function pollTask(
  deps: GenerationProcessorDependencies,
  item: GenerationWorkerItem,
  now: () => Date,
) {
  if (!item.providerTaskId) {
    throw new RetryableGenerationError("internal_error");
  }

  assertBeforeDeadline(item, now());
  let status: ProviderTaskStatus;
  try {
    status = await deps.provider.getStatus(item.providerTaskId);
  } catch (error) {
    providerError(error);
  }

  if (status.state === "failed") {
    providerStateFailure(status);
  }

  if (status.state === "queued" || status.state === "processing") {
    await deps.database.setStatus(item.id, "processing", now());
    return { kind: "pending" as const };
  }

  const finalizing = await deps.database.setStatus(item.id, "finalizing", now());
  if (finalizing.status === "succeeded" || finalizing.status === "failed") {
    return { kind: "terminal" as const, result: await terminalResult(deps, finalizing) };
  }

  return {
    kind: "succeeded" as const,
    item: finalizing,
    imageUrl: status.imageUrl,
  };
}

async function downloadAndStoreWork(
  deps: GenerationProcessorDependencies,
  item: GenerationWorkerItem,
  imageUrl: string,
) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const download = await downloadImage(
    imageUrl,
    fetchImpl,
    deps.downloadTimeoutMs ?? IMAGE_DOWNLOAD_TIMEOUT_MS,
  );
  const image = await validateImage(
    download.body,
    download.declaredType,
    deps.validateImage ?? validateGeneratedImage,
  );
  return storeImage(deps, item, image, download.body);
}

async function completeSucceededTask(
  deps: GenerationProcessorDependencies,
  item: GenerationWorkerItem,
  imageUrl: string,
  now: () => Date,
) {
  assertBeforeDeadline(item, now());
  const work = await downloadAndStoreWork(deps, item, imageUrl);
  assertBeforeDeadline(item, now());
  const status = await deps.database.finalizeSuccess(item.id, work, now());
  if (status === "failed") {
    return refundFailedItem(deps, item.id);
  }
  return "succeeded" as const;
}

async function runGenerationItem(
  deps: GenerationProcessorDependencies,
  itemId: string,
): Promise<WorkerResult> {
  const now = deps.now ?? (() => new Date());

  try {
    const attempt = await claimOrResume(deps, itemId, now);
    if (attempt.kind === "terminal") return attempt.result;

    let item = await submitTask(deps, attempt.item, now);
    if (item.status === "succeeded" || item.status === "failed") {
      return await terminalResult(deps, item);
    }

    const sleep = deps.sleep ?? defaultSleep;
    const pollIntervalMs = deps.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;

    for (;;) {
      assertBeforeDeadline(item, now());
      const polled = await pollTask(deps, item, now);

      if (polled.kind === "terminal") return polled.result;
      if (polled.kind === "succeeded") {
        return await completeSucceededTask(deps, polled.item, polled.imageUrl, now);
      }

      if (pollIntervalMs > 0) {
        await sleep(pollIntervalMs);
      }
      const refreshed = await deps.database.getItem(item.id);
      if (!refreshed) throw new Error("Generation item not found");
      item = refreshed;
    }
  } catch (error) {
    if (error instanceof RetryableGenerationError) {
      throw error;
    }
    if (error instanceof PermanentGenerationError) {
      try {
        return await persistFailure(deps, itemId, error, now);
      } catch {
        throw new RetryableGenerationError("internal_error");
      }
    }
    throw new RetryableGenerationError("internal_error");
  }
}

export function processGenerationItem(
  deps: GenerationProcessorDependencies,
  itemId: string,
): Promise<WorkerResult> {
  const existing = inFlightItems.get(itemId);
  if (existing) return existing;

  const tracked = runGenerationItem(deps, itemId).finally(() => {
    inFlightItems.delete(itemId);
  });
  inFlightItems.set(itemId, tracked);
  return tracked;
}

type TerminalProgress = {
  kind: "terminal";
  result: WorkerResult;
};

export type GenerationAttemptStart = TerminalProgress | { kind: "active" };

export type GenerationAttemptPoll =
  TerminalProgress | { kind: "pending" } | { kind: "succeeded"; imageUrl: string };

export type StoredGenerationProgress = TerminalProgress | { kind: "stored"; work: WorkerWork };

async function runDurableOperation<T extends { kind: string }>(
  deps: GenerationProcessorDependencies,
  itemId: string,
  operation: () => Promise<T>,
): Promise<T | TerminalProgress> {
  const now = deps.now ?? (() => new Date());

  try {
    return await operation();
  } catch (error) {
    if (error instanceof RetryableGenerationError) {
      throw error;
    }
    if (error instanceof PermanentGenerationError) {
      try {
        return {
          kind: "terminal",
          result: await persistFailure(deps, itemId, error, now),
        };
      } catch {
        throw new RetryableGenerationError("internal_error");
      }
    }
    throw new RetryableGenerationError("internal_error");
  }
}

async function loadOperationItem(
  deps: GenerationProcessorDependencies,
  itemId: string,
): Promise<GenerationWorkerItem | TerminalProgress> {
  const item = await deps.database.getItem(itemId);
  if (!item) throw new Error("Generation item not found");
  if (item.status === "succeeded" || item.status === "failed") {
    return {
      kind: "terminal",
      result: await terminalResult(deps, item),
    };
  }
  return item;
}

export async function startGenerationAttempt(
  deps: GenerationProcessorDependencies,
  itemId: string,
): Promise<GenerationAttemptStart> {
  const now = deps.now ?? (() => new Date());
  return runDurableOperation(deps, itemId, async () => {
    const attempt = await claimOrResume(deps, itemId, now);
    if (attempt.kind === "terminal") {
      return { kind: "terminal" as const, result: attempt.result };
    }
    return { kind: "active" as const };
  });
}

export async function submitGenerationAttempt(
  deps: GenerationProcessorDependencies,
  itemId: string,
): Promise<GenerationAttemptStart> {
  const now = deps.now ?? (() => new Date());
  return runDurableOperation(deps, itemId, async () => {
    const loaded = await loadOperationItem(deps, itemId);
    if ("kind" in loaded) return loaded;

    assertBeforeDeadline(loaded, now());
    const submitted = await submitTask(deps, loaded, now);
    if (submitted.status === "succeeded" || submitted.status === "failed") {
      return {
        kind: "terminal" as const,
        result: await terminalResult(deps, submitted),
      };
    }
    return { kind: "active" as const };
  });
}

export async function pollGenerationAttempt(
  deps: GenerationProcessorDependencies,
  itemId: string,
): Promise<GenerationAttemptPoll> {
  const now = deps.now ?? (() => new Date());
  return runDurableOperation(deps, itemId, async () => {
    const loaded = await loadOperationItem(deps, itemId);
    if ("kind" in loaded) return loaded;

    const polled = await pollTask(deps, loaded, now);
    if (polled.kind === "terminal") {
      return { kind: "terminal" as const, result: polled.result };
    }
    if (polled.kind === "pending") {
      return { kind: "pending" as const };
    }
    return {
      kind: "succeeded" as const,
      imageUrl: polled.imageUrl,
    };
  });
}

export async function downloadAndStoreGenerationAttempt(
  deps: GenerationProcessorDependencies,
  itemId: string,
  imageUrl: string,
): Promise<StoredGenerationProgress> {
  const now = deps.now ?? (() => new Date());
  return runDurableOperation(deps, itemId, async () => {
    const loaded = await loadOperationItem(deps, itemId);
    if ("kind" in loaded) return loaded;

    assertBeforeDeadline(loaded, now());
    const storedWork = await downloadAndStoreWork(deps, loaded, imageUrl);
    return { kind: "stored" as const, work: storedWork };
  });
}

export async function finalizeGenerationAttempt(
  deps: GenerationProcessorDependencies,
  itemId: string,
  workRecord: WorkerWork,
): Promise<TerminalProgress> {
  const now = deps.now ?? (() => new Date());
  return runDurableOperation(deps, itemId, async () => {
    const loaded = await loadOperationItem(deps, itemId);
    if ("kind" in loaded) return loaded;

    assertBeforeDeadline(loaded, now());
    const status = await deps.database.finalizeSuccess(itemId, workRecord, now());
    if (status === "failed") {
      return {
        kind: "terminal" as const,
        result: await refundFailedItem(deps, itemId),
      };
    }
    return { kind: "terminal" as const, result: "succeeded" as const };
  });
}

export async function expireGenerationAttempt(
  deps: GenerationProcessorDependencies,
  itemId: string,
): Promise<TerminalProgress> {
  return runDurableOperation(deps, itemId, async () => {
    const loaded = await loadOperationItem(deps, itemId);
    if ("kind" in loaded) return loaded;

    throw expireFailure();
  });
}

export function createGenerationProcessorDependencies(
  overrides: Partial<GenerationProcessorDependencies> = {},
): GenerationProcessorDependencies {
  const database = overrides.database ?? createDatabaseGenerationWorkerStore();
  const credits = overrides.credits ?? {
    refundGenerationItem: (itemId: string) =>
      defaultDb.transaction((tx) => refundGenerationItem(tx, itemId)),
  };

  return {
    provider: overrides.provider ?? createImageProvider(),
    storage: overrides.storage ?? createObjectStorage(),
    database,
    credits,
    fetchImpl: overrides.fetchImpl,
    now: overrides.now,
    sleep: overrides.sleep,
    pollIntervalMs: overrides.pollIntervalMs,
    downloadTimeoutMs: overrides.downloadTimeoutMs,
    validateImage: overrides.validateImage,
  };
}
