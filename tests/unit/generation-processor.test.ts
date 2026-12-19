import { Readable } from "node:stream";
import sharp from "sharp";
import { beforeAll, describe, expect, it, vi } from "vitest";
import * as inngestRoute from "@/app/api/inngest/route";
import type { ImageProvider, ProviderTaskStatus } from "@/server/providers/types";
import { ProviderRejectedError } from "@/server/providers/types";
import { MAX_IMAGE_BYTES } from "@/server/storage/image-validation";
import type { ObjectStorage } from "@/server/storage/types";
import {
  processGenerationItem,
  type GenerationProcessorDependencies,
  type GenerationWorkerDatabase,
  type GenerationWorkerItem,
  type WorkerFailure,
  type WorkerWork,
} from "@/server/generation/processor";
import {
  processGenerationItemFn,
  runGenerationItemWithSteps,
  type DurableStepRunner,
} from "@/server/inngest/functions";

type FakeWorkerOptions = {
  statuses?: ProviderTaskStatus[];
  submitError?: Error;
  imageBytes?: Buffer;
  imageUrl?: string;
  responseHeaders?: HeadersInit;
  initialStatus?: GenerationWorkerItem["status"];
  processingStartedAt?: Date;
  now?: Date;
  fetchError?: Error;
  storageError?: Error;
  imageResponse?: () => Response | Promise<Response>;
};

function createFakeWorkerDeps(options: FakeWorkerOptions = {}) {
  const now = options.now ?? new Date("2026-12-19T12:00:00.000Z");
  let image = options.imageBytes ?? Buffer.from("not-an-image");
  const item: GenerationWorkerItem & { errorCode: string | null } = {
    id: "item-1",
    batchId: "batch-1",
    userId: "user-1",
    providerTaskId: null,
    status: options.initialStatus ?? "queued",
    attempts: options.initialStatus && options.initialStatus !== "queued" ? 1 : 0,
    processingStartedAt:
      options.processingStartedAt ??
      (options.initialStatus && options.initialStatus !== "queued" ? now : null),
    prompt: "A lighthouse in winter fog",
    templateSnapshot: { slug: "winter" },
    aspectRatio: "16:9",
    errorCode: null,
  };
  const works = new Map<string, WorkerWork>();
  const refunded = new Set<string>();
  let recordedRefunds = 0;
  let statusIndex = 0;

  const provider: ImageProvider = {
    submit: vi.fn(async () => {
      if (options.submitError) throw options.submitError;
      return { taskId: "provider-task-1" };
    }),
    getStatus: vi.fn(async () => {
      const configured = options.statuses ?? [
        { state: "succeeded", imageUrl: "https://images.example/result.png" },
      ];
      const status = configured[Math.min(statusIndex, configured.length - 1)];
      statusIndex += 1;
      return status;
    }),
  };

  const storage: ObjectStorage = {
    putPrivate: vi.fn(async (input) => {
      if (options.storageError) throw options.storageError;
      return { key: input.key };
    }),
    putPublic: vi.fn(async (input) => ({ key: input.key })),
    getSignedUrl: vi.fn(async () => "https://storage.example/private"),
    delete: vi.fn(async () => undefined),
    getObject: vi.fn(async () => ({
      body: Readable.from([]),
      contentType: null,
      contentLength: null,
    })),
  };

  const database: GenerationWorkerDatabase = {
    async getItem(itemId) {
      return itemId === item.id ? { ...item } : null;
    },
    async claimQueued(itemId, startedAt) {
      if (itemId !== item.id || item.status !== "queued") return null;
      Object.assign(item, {
        status: "submitting",
        attempts: item.attempts + 1,
        processingStartedAt: startedAt,
      });
      return { ...item };
    },
    async resumeItem(itemId, _now, deadlineCutoff) {
      if (
        itemId !== item.id ||
        !["submitting", "processing", "finalizing"].includes(item.status) ||
        !item.processingStartedAt ||
        item.processingStartedAt <= deadlineCutoff
      ) {
        return null;
      }
      item.attempts += 1;
      return { ...item };
    },
    async saveProviderTask(itemId, taskId) {
      if (itemId !== item.id) throw new Error("missing");
      if (item.providerTaskId === null) {
        item.providerTaskId = taskId;
        if (item.status === "submitting") item.status = "processing";
      }
      return { ...item };
    },
    async setStatus(itemId, status) {
      if (itemId !== item.id) throw new Error("missing");
      if (!["succeeded", "failed"].includes(item.status)) {
        if (
          item.status === "submitting" ||
          (item.status === "processing" && status !== "processing")
        ) {
          item.status = status;
        }
      }
      return { ...item };
    },
    async finalizeSuccess(itemId, work) {
      if (itemId !== item.id) throw new Error("missing");
      if (item.status === "failed") return "failed";
      works.set(itemId, { ...work });
      item.status = "succeeded";
      return "succeeded";
    },
    async failItem(itemId, failure: WorkerFailure) {
      if (itemId !== item.id) throw new Error("missing");
      if (item.status === "succeeded") return "succeeded";
      item.status = "failed";
      item.errorCode = failure.code;
      return "failed";
    },
  };

  const refundGenerationItem = vi.fn(async (itemId: string) => {
    if (itemId !== item.id) throw new Error("missing");
    if (item.status !== "failed") throw new Error("generation item is not failed");
    if (!refunded.has(itemId)) {
      refunded.add(itemId);
      recordedRefunds += 1;
      return "refunded" as const;
    }
    return "already_refunded" as const;
  });

  const fetchImpl = vi.fn(async () => {
    if (options.fetchError) throw options.fetchError;
    if (options.imageResponse) return options.imageResponse();
    return new Response(new Uint8Array(image), {
      status: 200,
      headers: {
        "content-type": "image/png",
        "content-length": String(image.byteLength),
        ...Object.fromEntries(new Headers(options.responseHeaders).entries()),
      },
    });
  }) as typeof fetch;

  const deps: GenerationProcessorDependencies = {
    provider,
    storage,
    database,
    credits: {
      refundGenerationItem,
    },
    fetchImpl,
    now: () => new Date(now),
    sleep: vi.fn(async () => undefined),
    pollIntervalMs: 0,
  };

  return {
    deps,
    item,
    works,
    refundGenerationItem,
    get recordedRefunds() {
      return recordedRefunds;
    },
    setImage(bytes: Buffer) {
      image = bytes;
    },
  };
}

describe("generation processor", () => {
  let validPng: Buffer;

  beforeAll(async () => {
    validPng = await sharp({
      create: { width: 64, height: 64, channels: 3, background: "#336699" },
    })
      .png()
      .toBuffer();
  });

  it("stores a successful image and completes the item once", async () => {
    const fake = createFakeWorkerDeps({
      imageBytes: validPng,
      statuses: [
        { state: "processing" },
        { state: "succeeded", imageUrl: "https://images.example/result.png" },
      ],
    });

    await expect(processGenerationItem(fake.deps, "item-1")).resolves.toBe("succeeded");

    expect(fake.deps.storage.putPrivate).toHaveBeenCalledOnce();
    expect(fake.deps.storage.putPrivate).toHaveBeenCalledWith({
      key: "works/user-1/item-1.png",
      body: validPng,
      contentType: "image/png",
      contentLength: validPng.byteLength,
    });
    expect(fake.works.get("item-1")).toMatchObject({
      objectKey: "works/user-1/item-1.png",
      mimeType: "image/png",
      width: 64,
      height: 64,
      sizeBytes: validPng.byteLength,
    });
    expect(fake.refundGenerationItem).not.toHaveBeenCalled();

    await expect(processGenerationItem(fake.deps, "item-1")).resolves.toBe("succeeded");
    expect(fake.works).toHaveLength(1);
    expect(fake.deps.provider.submit).toHaveBeenCalledOnce();
    expect(fake.deps.storage.putPrivate).toHaveBeenCalledOnce();
  });

  it("refunds exactly once after a permanent provider rejection", async () => {
    const fake = createFakeWorkerDeps({
      submitError: new ProviderRejectedError("provider_rejected"),
    });

    await expect(processGenerationItem(fake.deps, "item-1")).resolves.toBe("failed");
    await expect(processGenerationItem(fake.deps, "item-1")).resolves.toBe("failed");

    expect(fake.refundGenerationItem).toHaveBeenCalledTimes(2);
    expect(fake.recordedRefunds).toBe(1);
    expect(fake.item).toMatchObject({
      status: "failed",
      errorCode: "provider_rejected",
    });
  });

  it("throws a safe retryable error for retryable provider failures without refunding", async () => {
    const fake = createFakeWorkerDeps({
      statuses: [
        {
          state: "failed",
          code: "provider_unavailable",
          message: "RAW_PROVIDER_SECRET",
          retryable: true,
        },
      ],
    });

    const error = await processGenerationItem(fake.deps, "item-1").catch(
      (caught: unknown) => caught,
    );

    expect(error).toMatchObject({
      code: "provider_unavailable",
      retryable: true,
    });
    expect((error as Error).message).not.toContain("RAW_PROVIDER_SECRET");
    expect(fake.item.status).toBe("processing");
    expect(fake.item.providerTaskId).toBe("provider-task-1");
    expect(fake.refundGenerationItem).not.toHaveBeenCalled();
  });

  it("expires and refunds an in-progress item after its five-minute deadline", async () => {
    const now = new Date("2026-12-19T12:05:00.000Z");
    const fake = createFakeWorkerDeps({
      initialStatus: "processing",
      processingStartedAt: new Date("2026-12-19T12:00:00.000Z"),
      now,
    });
    fake.item.providerTaskId = "provider-task-1";

    await expect(processGenerationItem(fake.deps, "item-1")).resolves.toBe("failed");

    expect(fake.item).toMatchObject({
      status: "failed",
      errorCode: "provider_timeout",
    });
    expect(fake.recordedRefunds).toBe(1);
    expect(fake.deps.provider.getStatus).not.toHaveBeenCalled();
  });

  it("rejects a non-HTTPS image URL without downloading it", async () => {
    const fake = createFakeWorkerDeps({
      imageBytes: validPng,
      statuses: [{ state: "succeeded", imageUrl: "http://images.example/result.png" }],
    });

    await expect(processGenerationItem(fake.deps, "item-1")).resolves.toBe("failed");

    expect(fake.deps.fetchImpl).not.toHaveBeenCalled();
    expect(fake.deps.storage.putPrivate).not.toHaveBeenCalled();
    expect(fake.item.errorCode).toBe("download_failed");
    expect(fake.recordedRefunds).toBe(1);
  });

  it("rejects an image whose declared Content-Length exceeds 20 MB", async () => {
    const fake = createFakeWorkerDeps({
      imageBytes: validPng,
      statuses: [{ state: "succeeded", imageUrl: "https://images.example/oversized.png" }],
      responseHeaders: { "content-length": String(MAX_IMAGE_BYTES + 1) },
    });

    await expect(processGenerationItem(fake.deps, "item-1")).resolves.toBe("failed");

    expect(fake.deps.storage.putPrivate).not.toHaveBeenCalled();
    expect(fake.item.errorCode).toBe("download_failed");
    expect(fake.recordedRefunds).toBe(1);
  });

  it("stops reading an image stream when actual bytes exceed 20 MB", async () => {
    const chunk = new Uint8Array(1024 * 1024);
    let emitted = 0;
    const imageResponse = () =>
      new Response(
        new ReadableStream<Uint8Array>(
          {
            pull(controller) {
              emitted += 1;
              if (emitted > 21) {
                controller.close();
                return;
              }
              controller.enqueue(chunk);
            },
          },
          { highWaterMark: 0 },
        ),
        {
          status: 200,
          headers: { "content-type": "image/png" },
        },
      );
    const fake = createFakeWorkerDeps({
      statuses: [{ state: "succeeded", imageUrl: "https://images.example/oversized.png" }],
      imageResponse,
    });

    await expect(processGenerationItem(fake.deps, "item-1")).resolves.toBe("failed");

    expect(emitted).toBeLessThanOrEqual(21);
    expect(fake.deps.storage.putPrivate).not.toHaveBeenCalled();
    expect(fake.item.errorCode).toBe("download_failed");
  });

  it("keeps an oversized response permanent when stream cancellation fails", async () => {
    const chunk = new Uint8Array(1024 * 1024);
    let emitted = 0;
    const fake = createFakeWorkerDeps({
      statuses: [{ state: "succeeded", imageUrl: "https://images.example/oversized.png" }],
      imageResponse: () =>
        new Response(
          new ReadableStream<Uint8Array>(
            {
              pull(controller) {
                emitted += 1;
                controller.enqueue(chunk);
              },
              cancel() {
                throw new Error("RAW_STREAM_CANCEL_SECRET");
              },
            },
            { highWaterMark: 0 },
          ),
          {
            status: 200,
            headers: { "content-type": "image/png" },
          },
        ),
    });

    await expect(processGenerationItem(fake.deps, "item-1")).resolves.toBe("failed");

    expect(emitted).toBe(21);
    expect(fake.item.errorCode).toBe("download_failed");
    expect(fake.recordedRefunds).toBe(1);
  });

  it("aborts an image download after the configured timeout boundary", async () => {
    const fake = createFakeWorkerDeps({
      statuses: [{ state: "succeeded", imageUrl: "https://images.example/result.png" }],
      imageResponse: () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start() {
              // Keep the stream open so only the timeout can settle the request.
            },
          }),
          {
            status: 200,
            headers: { "content-type": "image/png" },
          },
        ),
    });
    fake.deps.downloadTimeoutMs = 10;

    const error = await processGenerationItem(fake.deps, "item-1").catch(
      (caught: unknown) => caught,
    );

    expect(error).toMatchObject({ code: "download_failed", retryable: true });
    expect(fake.refundGenerationItem).not.toHaveBeenCalled();
    expect(fake.deps.storage.putPrivate).not.toHaveBeenCalled();
  });

  it("resumes with the saved provider task instead of submitting twice", async () => {
    const fake = createFakeWorkerDeps({
      imageBytes: validPng,
      statuses: [
        {
          state: "failed",
          code: "provider_unavailable",
          message: "RAW_PROVIDER_SECRET",
          retryable: true,
        },
        { state: "succeeded", imageUrl: "https://images.example/result.png" },
      ],
    });

    await expect(processGenerationItem(fake.deps, "item-1")).rejects.toMatchObject({
      code: "provider_unavailable",
      retryable: true,
    });
    await expect(processGenerationItem(fake.deps, "item-1")).resolves.toBe("succeeded");

    expect(fake.deps.provider.submit).toHaveBeenCalledOnce();
    expect(fake.item.providerTaskId).toBe("provider-task-1");
    expect(fake.item.attempts).toBe(2);
  });

  it("keeps polling while the five-minute deadline has not elapsed", async () => {
    const statuses: ProviderTaskStatus[] = [
      ...Array.from({ length: 60 }, () => ({ state: "processing" as const })),
      { state: "succeeded", imageUrl: "https://images.example/result.png" },
    ];
    const fake = createFakeWorkerDeps({
      imageBytes: validPng,
      statuses,
    });

    await expect(processGenerationItem(fake.deps, "item-1")).resolves.toBe("succeeded");

    expect(fake.deps.provider.getStatus).toHaveBeenCalledTimes(61);
    expect(fake.recordedRefunds).toBe(0);
  });

  it("deduplicates concurrent process calls for the same item", async () => {
    let releaseImage: (() => void) | undefined;
    const imageGate = new Promise<void>((resolve) => {
      releaseImage = resolve;
    });
    const fake = createFakeWorkerDeps({
      imageBytes: validPng,
      statuses: [{ state: "succeeded", imageUrl: "https://images.example/result.png" }],
      imageResponse: async () => {
        await imageGate;
        return new Response(new Uint8Array(validPng), {
          status: 200,
          headers: { "content-type": "image/png" },
        });
      },
    });

    const first = processGenerationItem(fake.deps, "item-1");
    await vi.waitFor(() => {
      expect(fake.deps.fetchImpl).toHaveBeenCalledOnce();
    });
    const second = processGenerationItem(fake.deps, "item-1");
    releaseImage?.();

    await expect(Promise.all([first, second])).resolves.toEqual(["succeeded", "succeeded"]);
    expect(fake.deps.provider.submit).toHaveBeenCalledOnce();
    expect(fake.deps.storage.putPrivate).toHaveBeenCalledOnce();
    expect(fake.recordedRefunds).toBe(0);
  });

  it("runs provider polling as durable steps separated by step.sleep", async () => {
    const fake = createFakeWorkerDeps({
      imageBytes: validPng,
      statuses: [
        { state: "processing" },
        { state: "succeeded", imageUrl: "https://images.example/result.png" },
      ],
    });
    const stepIds: string[] = [];
    const step: DurableStepRunner = {
      run: async (id, fn) => {
        stepIds.push(id);
        return fn();
      },
      sleep: async (id) => {
        stepIds.push(id);
      },
    };

    await expect(runGenerationItemWithSteps({ itemId: "item-1" }, fake.deps, step)).resolves.toBe(
      "succeeded",
    );

    expect(stepIds).toEqual([
      "start-generation",
      "submit-generation",
      "poll-generation-0",
      "wait-before-poll-0",
      "poll-generation-1",
      "download-and-store-generation",
      "finalize-generation",
    ]);
    expect(fake.deps.storage.putPrivate).toHaveBeenCalledOnce();
    expect(fake.works).toHaveLength(1);
  });

  it("configures retries, event idempotency, and cancellation on the Inngest function", () => {
    expect(processGenerationItemFn.opts).toMatchObject({
      id: "process-generation-item",
      triggers: [{ event: "generation/item.requested" }],
      retries: 3,
      idempotency: "event.data.outboxId",
      singleton: {
        key: "event.data.itemId",
        mode: "skip",
      },
      cancelOn: [
        {
          event: "generation/item.cancel",
          match: "data.itemId",
        },
      ],
    });
  });

  it("exposes the Inngest handler through the GET, POST, and PUT route contract", () => {
    expect(inngestRoute.GET).toBeTypeOf("function");
    expect(inngestRoute.POST).toBeTypeOf("function");
    expect(inngestRoute.PUT).toBeTypeOf("function");
  });
});
