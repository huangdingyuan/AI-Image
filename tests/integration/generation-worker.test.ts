// @vitest-environment node

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createGenerationRequest } from "@/server/generation/service";
import {
  createGenerationProcessorDependencies,
  processGenerationItem,
  RetryableGenerationError,
} from "@/server/generation/processor";
import { recomputeBatchState, reconcileGenerationWork } from "@/server/generation/status";
import { db, pool } from "@/server/db/client";
import {
  creditTransaction,
  creditWallet,
  generationBatch,
  generationItem,
  outboxEvent,
  user,
  work,
} from "@/server/db/schema";
import type { ImageProvider, ProviderTaskStatus } from "@/server/providers/types";
import { ProviderRejectedError } from "@/server/providers/types";
import { createFakeStorage } from "@/server/storage/fake";
import type { OutboxTransport } from "@/server/outbox/service";
import { clearDatabase, resetDatabase } from "./helpers";

type ProviderHandler = (
  taskNumber: number,
) => Promise<ProviderTaskStatus> | ProviderTaskStatus;

function createScriptedProvider(handler: ProviderHandler) {
  let nextTask = 1;
  const taskNumbers = new Map<string, number>();

  const provider: ImageProvider = {
    submit: vi.fn(async () => {
      const taskId = `task-${randomUUID()}`;
      taskNumbers.set(taskId, nextTask);
      nextTask += 1;
      return { taskId };
    }),
    getStatus: vi.fn(async (taskId) => {
      const taskNumber = taskNumbers.get(taskId);
      if (!taskNumber) throw new Error("Unknown test task");
      return handler(taskNumber);
    }),
  };

  return provider;
}

const acceptingTransport: OutboxTransport = {
  async send() {
    return undefined;
  },
};

async function createGeneration(
  options: {
    count?: number;
    balance?: number;
    prompt?: string;
    transport?: OutboxTransport;
  } = {},
) {
  const userId = randomUUID();
  await db.insert(user).values({
    id: userId,
    name: "Worker Test User",
    email: `${userId}@example.com`,
    emailVerified: true,
  });
  await db.insert(creditWallet).values({
    userId,
    balance: options.balance ?? 10,
  });

  const created = await createGenerationRequest(
    {
      userId,
      prompt: options.prompt ?? "A lighthouse in winter fog",
      aspectRatio: "16:9",
      count: options.count ?? 1,
      idempotencyKey: randomUUID(),
    },
    { dispatchTransport: options.transport ?? acceptingTransport },
  );
  return { userId, ...created };
}

async function getBalance(userId: string) {
  const [wallet] = await db
    .select({ balance: creditWallet.balance })
    .from(creditWallet)
    .where(eq(creditWallet.userId, userId));
  return wallet?.balance;
}

async function getItem(itemId: string) {
  const [item] = await db.select().from(generationItem).where(eq(generationItem.id, itemId));
  return item;
}

async function getBatch(batchId: string) {
  const [batch] = await db.select().from(generationBatch).where(eq(generationBatch.id, batchId));
  return batch;
}

async function getRefundLedger(itemId: string) {
  return db
    .select()
    .from(creditTransaction)
    .where(eq(creditTransaction.idempotencyKey, `refund:${itemId}`));
}

describe("durable generation worker", () => {
  let validPng: Buffer;

  beforeAll(async () => {
    validPng = await sharp({
      create: { width: 64, height: 64, channels: 3, background: "#336699" },
    })
      .png()
      .toBuffer();
    await resetDatabase();
  });

  beforeEach(async () => {
    await clearDatabase();
  });

  afterAll(async () => {
    await pool.end();
  });

  function workerDeps(
    provider: ImageProvider,
    options: { now?: () => Date; namespace?: string } = {},
  ) {
    const storage = createFakeStorage({
      namespace: options.namespace ?? `worker-${randomUUID()}`,
      baseUrl: "https://storage.example",
    });
    const fetchImpl = vi.fn(
      async () =>
        new Response(new Uint8Array(validPng), {
          status: 200,
          headers: {
            "content-type": "image/png",
            "content-length": String(validPng.byteLength),
          },
        }),
    ) as typeof fetch;

    return createGenerationProcessorDependencies({
      provider,
      storage,
      fetchImpl,
      now: options.now,
      sleep: async () => undefined,
      pollIntervalMs: 0,
    });
  }

  it("persists the private work and terminal batch state exactly once", async () => {
    const created = await createGeneration({ balance: 2 });
    const provider = createScriptedProvider((taskNumber) =>
      taskNumber === 1
        ? { state: "succeeded", imageUrl: "https://images.example/result.png" }
        : { state: "processing" },
    );
    const storage = createFakeStorage({
      namespace: `worker-${randomUUID()}`,
      baseUrl: "https://storage.example",
    });
    const putPrivate = vi.spyOn(storage, "putPrivate");
    const deps = createGenerationProcessorDependencies({
      provider,
      storage,
      fetchImpl: vi.fn(
        async () =>
          new Response(new Uint8Array(validPng), {
            status: 200,
            headers: { "content-type": "image/png" },
          }),
      ) as typeof fetch,
      sleep: async () => undefined,
      pollIntervalMs: 0,
    });

    await expect(processGenerationItem(deps, created.itemIds[0])).resolves.toBe("succeeded");

    const item = await getItem(created.itemIds[0]);
    expect(item).toMatchObject({
      status: "succeeded",
      attempts: 1,
      providerTaskId: expect.stringMatching(/^task-/),
      objectKey: `works/${created.userId}/${created.itemIds[0]}.png`,
      errorCode: null,
      refundedAt: null,
    });
    expect(item.processingStartedAt).toBeInstanceOf(Date);
    expect(item.completedAt).toBeInstanceOf(Date);

    const works = await db.select().from(work).where(eq(work.itemId, created.itemIds[0]));
    expect(works).toHaveLength(1);
    expect(works[0]).toMatchObject({
      userId: created.userId,
      itemId: created.itemIds[0],
      objectKey: `works/${created.userId}/${created.itemIds[0]}.png`,
      prompt: "A lighthouse in winter fog",
      mimeType: "image/png",
      width: 64,
      height: 64,
      sizeBytes: validPng.byteLength,
    });
    expect((await getBatch(created.batchId)).status).toBe("completed");
    expect(await getRefundLedger(created.itemIds[0])).toHaveLength(0);
    expect(await getBalance(created.userId)).toBe(1);
    expect(provider.submit).toHaveBeenCalledWith({
      prompt: "A lighthouse in winter fog",
      aspectRatio: "16:9",
    });
    expect(putPrivate).toHaveBeenCalledOnce();

    await expect(processGenerationItem(deps, created.itemIds[0])).resolves.toBe("succeeded");
    const worksAfterRetry = await db.select().from(work).where(eq(work.itemId, created.itemIds[0]));
    expect(worksAfterRetry).toHaveLength(1);
    expect(provider.submit).toHaveBeenCalledOnce();
    expect(putPrivate).toHaveBeenCalledOnce();
  });

  it("deduplicates concurrent calls while processing a real database item", async () => {
    const created = await createGeneration();
    let releasePoll: (() => void) | undefined;
    const pollGate = new Promise<void>((resolve) => {
      releasePoll = resolve;
    });
    const provider = createScriptedProvider(async () => {
      await pollGate;
      return { state: "succeeded", imageUrl: "https://images.example/result.png" };
    });
    const deps = workerDeps(provider);

    const first = processGenerationItem(deps, created.itemIds[0]);
    await vi.waitFor(() => {
      expect(provider.submit).toHaveBeenCalledOnce();
      expect(provider.getStatus).toHaveBeenCalledOnce();
    });
    expect((await getBatch(created.batchId)).status).toBe("processing");
    const second = processGenerationItem(deps, created.itemIds[0]);
    releasePoll?.();

    await expect(Promise.all([first, second])).resolves.toEqual(["succeeded", "succeeded"]);
    expect(provider.submit).toHaveBeenCalledOnce();
    expect(await db.select().from(work).where(eq(work.itemId, created.itemIds[0]))).toHaveLength(1);
  });

  it("permanently fails and refunds a rejected item once across retries", async () => {
    const created = await createGeneration({ balance: 3 });
    const provider: ImageProvider = {
      submit: vi.fn(async () => {
        throw new ProviderRejectedError("raw_provider_code");
      }),
      getStatus: vi.fn(async () => ({ state: "processing" as const })),
    };
    const deps = workerDeps(provider);

    await expect(processGenerationItem(deps, created.itemIds[0])).resolves.toBe("failed");
    await expect(processGenerationItem(deps, created.itemIds[0])).resolves.toBe("failed");

    const item = await getItem(created.itemIds[0]);
    expect(item).toMatchObject({
      status: "failed",
      errorCode: "provider_rejected",
      errorMessage: "Image request was rejected",
    });
    expect(item.refundedAt).toBeInstanceOf(Date);
    expect(await getRefundLedger(created.itemIds[0])).toHaveLength(1);
    expect(await getBalance(created.userId)).toBe(3);
    expect((await getBatch(created.batchId)).status).toBe("failed");
    expect(provider.submit).toHaveBeenCalledOnce();
  });

  it("resumes a retryable item with its provider task and never exposes raw errors", async () => {
    const created = await createGeneration();
    const statuses: ProviderTaskStatus[] = [
      {
        state: "failed",
        code: "provider_unavailable",
        message: "RAW_PROVIDER_RESPONSE_SECRET",
        retryable: true,
      },
      { state: "succeeded", imageUrl: "https://images.example/result.png" },
    ];
    const provider = createScriptedProvider(() => {
      const status = statuses.shift();
      if (!status) throw new Error("Missing test status");
      return status;
    });
    const deps = workerDeps(provider);

    const error = await processGenerationItem(deps, created.itemIds[0]).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(RetryableGenerationError);
    expect(error).toMatchObject({
      code: "provider_unavailable",
      retryable: true,
    });
    expect((error as Error).message).not.toContain("RAW_PROVIDER_RESPONSE_SECRET");

    const retryableItem = await getItem(created.itemIds[0]);
    expect(retryableItem).toMatchObject({
      status: "processing",
      attempts: 1,
      errorCode: null,
      refundedAt: null,
    });
    expect(retryableItem.providerTaskId).toEqual(expect.stringMatching(/^task-/));
    expect(await getRefundLedger(created.itemIds[0])).toHaveLength(0);

    await expect(processGenerationItem(deps, created.itemIds[0])).resolves.toBe("succeeded");

    expect(provider.submit).toHaveBeenCalledOnce();
    expect((await getItem(created.itemIds[0])).attempts).toBe(2);
    expect((await getBatch(created.batchId)).status).toBe("completed");
  });

  it("expires an item at the five-minute boundary and refunds it once", async () => {
    const created = await createGeneration();
    const now = new Date("2026-12-19T12:06:00.000Z");
    await db
      .update(generationItem)
      .set({
        status: "processing",
        attempts: 1,
        providerTaskId: "expired-task",
        processingStartedAt: new Date("2026-12-19T12:00:00.000Z"),
        updatedAt: new Date("2026-12-19T12:00:00.000Z"),
      })
      .where(eq(generationItem.id, created.itemIds[0]));
    const provider = createScriptedProvider(() => ({
      state: "succeeded",
      imageUrl: "https://images.example/result.png",
    }));
    const deps = workerDeps(provider, { now: () => new Date(now) });

    await expect(processGenerationItem(deps, created.itemIds[0])).resolves.toBe("failed");

    expect(provider.getStatus).not.toHaveBeenCalled();
    expect(await getItem(created.itemIds[0])).toMatchObject({
      status: "failed",
      errorCode: "provider_timeout",
      refundedAt: expectedDate(),
    });
    expect(await getRefundLedger(created.itemIds[0])).toHaveLength(1);
    expect((await getBatch(created.batchId)).status).toBe("failed");
  });

  it("marks a mixed terminal batch partially_failed and refunds only the failure", async () => {
    const created = await createGeneration({ count: 2, balance: 5 });
    const provider = createScriptedProvider((taskNumber) =>
      taskNumber === 1
        ? { state: "succeeded", imageUrl: "https://images.example/result.png" }
        : {
            state: "failed",
            code: "provider_rejected",
            message: "Image request was rejected",
            retryable: false,
          },
    );
    const deps = workerDeps(provider);

    await expect(processGenerationItem(deps, created.itemIds[0])).resolves.toBe("succeeded");
    await expect(processGenerationItem(deps, created.itemIds[1])).resolves.toBe("failed");

    expect((await getBatch(created.batchId)).status).toBe("partially_failed");
    expect(await getBalance(created.userId)).toBe(4);
    expect(await getRefundLedger(created.itemIds[0])).toHaveLength(0);
    expect(await getRefundLedger(created.itemIds[1])).toHaveLength(1);
  });

  it("recomputes terminal batches without moving an existing terminal state backwards", async () => {
    const created = await createGeneration({ count: 2 });
    await db
      .update(generationBatch)
      .set({ status: "completed", completedAt: new Date("2026-12-19T11:00:00.000Z") })
      .where(eq(generationBatch.id, created.batchId));
    await db
      .update(generationItem)
      .set({ status: "processing" })
      .where(eq(generationItem.id, created.itemIds[0]));

    await expect(recomputeBatchState(created.batchId)).resolves.toBe("completed");
    expect((await getBatch(created.batchId)).status).toBe("completed");
  });

  it("reconciles pending delivery, stale work, and stuck terminal batches", async () => {
    const failedTransport: OutboxTransport = {
      async send() {
        throw new Error("RAW_INNGEST_SECRET");
      },
    };
    const older = await createGeneration({ transport: failedTransport });
    const newer = await createGeneration({ transport: failedTransport });
    const stale = await createGeneration();
    const stuck = await createGeneration();
    const active = await createGeneration();

    const pending = await db.select().from(outboxEvent).where(eq(outboxEvent.status, "pending"));
    const olderOutbox = pending.find((row) => row.payload.itemId === older.itemIds[0]);
    const newerOutbox = pending.find((row) => row.payload.itemId === newer.itemIds[0]);
    if (!olderOutbox || !newerOutbox) throw new Error("Missing pending outbox rows");
    await db
      .update(outboxEvent)
      .set({ createdAt: new Date("2026-12-19T12:00:00.000Z") })
      .where(eq(outboxEvent.id, olderOutbox.id));
    await db
      .update(outboxEvent)
      .set({ createdAt: new Date("2026-12-19T12:01:00.000Z") })
      .where(eq(outboxEvent.id, newerOutbox.id));

    await db
      .update(generationItem)
      .set({
        status: "processing",
        attempts: 1,
        providerTaskId: "stale-task",
        processingStartedAt: new Date("2026-12-19T11:54:00.000Z"),
      })
      .where(eq(generationItem.id, stale.itemIds[0]));
    await db
      .update(generationItem)
      .set({
        status: "succeeded",
        completedAt: new Date("2026-12-19T12:00:00.000Z"),
      })
      .where(eq(generationItem.id, stuck.itemIds[0]));
    await db
      .update(generationItem)
      .set({
        status: "processing",
        attempts: 1,
        processingStartedAt: new Date("2026-12-19T11:59:00.000Z"),
      })
      .where(eq(generationItem.id, active.itemIds[0]));

    const sent: string[] = [];
    const transport: OutboxTransport = {
      async send(event) {
        sent.push(event.id);
      },
    };

    const result = await reconcileGenerationWork({
      transport,
      now: () => new Date("2026-12-19T12:02:00.000Z"),
    });

    expect(result).toEqual({ pending: 2, timedOut: 1, completed: 1 });
    expect(sent).toEqual([`outbox:${olderOutbox.id}`, `outbox:${newerOutbox.id}`]);
    expect(
      await db
        .select({ status: outboxEvent.status })
        .from(outboxEvent)
        .where(eq(outboxEvent.id, olderOutbox.id)),
    ).toEqual([{ status: "delivered" }]);
    expect((await getItem(stale.itemIds[0])).status).toBe("failed");
    expect(await getRefundLedger(stale.itemIds[0])).toHaveLength(1);
    expect((await getBatch(stuck.batchId)).status).toBe("completed");
    expect((await getItem(active.itemIds[0])).status).toBe("processing");
    expect(await getRefundLedger(active.itemIds[0])).toHaveLength(0);
  });
});

function expectedDate() {
  return expect.any(Date);
}
