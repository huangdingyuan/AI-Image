// @vitest-environment node

import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { InsufficientCreditsError } from "@/server/credits/errors";
import { db, pool } from "@/server/db/client";
import {
  creditWallet,
  generationBatch,
  generationItem,
  outboxEvent,
  user,
  work,
} from "@/server/db/schema";
import {
  GenerationBatchNotFoundError,
  GenerationUnverifiedEmailError,
  UnfinishedBatchLimitError,
} from "@/server/generation/errors";
import { getGenerationBatchForUser } from "@/server/generation/queries";
import { createGenerationRequest } from "@/server/generation/service";
import { dispatchPendingOutbox, type OutboxTransport } from "@/server/outbox/service";
import { resetDatabase } from "./helpers";

const EVENT_NAME = "generation/item.requested";

type CapturedEvent = Parameters<OutboxTransport["send"]>[0];

function createCapturingTransport(options: { fail?: boolean } = {}) {
  const events: CapturedEvent[] = [];
  const transport: OutboxTransport = {
    async send(event) {
      events.push(event);
      if (options.fail) throw new Error("RAW_TRANSPORT_DATABASE_SECRET");
    },
  };
  return { events, transport };
}

async function createVerifiedUser(
  options: { balance?: number; disabled?: boolean; emailVerified?: boolean } = {},
) {
  const userId = randomUUID();
  await db.insert(user).values({
    id: userId,
    name: "Generation User",
    email: `${userId}@example.com`,
    emailVerified: options.emailVerified ?? true,
    disabledAt: options.disabled ? new Date() : null,
  });
  await db.insert(creditWallet).values({
    userId,
    balance: options.balance ?? 30,
  });
  return userId;
}

function generationInput(
  userId: string,
  overrides: Partial<Parameters<typeof createGenerationRequest>[0]> = {},
) {
  return {
    userId,
    prompt: "A rainy seaside street after dark, cinematic light",
    aspectRatio: "16:9" as const,
    count: 2,
    idempotencyKey: randomUUID(),
    ...overrides,
  };
}

async function getBalance(userId: string) {
  const [wallet] = await db
    .select({ balance: creditWallet.balance })
    .from(creditWallet)
    .where(eq(creditWallet.userId, userId));
  return wallet?.balance;
}

async function getBatchRows(userId: string) {
  return db.select().from(generationBatch).where(eq(generationBatch.userId, userId));
}

async function countGenerationItems(batchId: string) {
  const items = await db
    .select({ id: generationItem.id })
    .from(generationItem)
    .where(eq(generationItem.batchId, batchId));
  return items.length;
}

async function getOutboxRowsForBatch(batchId: string) {
  return db
    .select()
    .from(outboxEvent)
    .where(sql`${outboxEvent.payload}->>'batchId' = ${batchId}`);
}

beforeAll(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await pool.end();
});

describe("generation submission", () => {
  it("charges once and returns the same batch for a duplicate idempotency key", async () => {
    const userId = await createVerifiedUser();
    const { events, transport } = createCapturingTransport();
    const input = generationInput(userId, {
      idempotencyKey: "41111111-1111-4111-8111-111111111111",
    });

    const first = await createGenerationRequest(input, { dispatchTransport: transport });
    const second = await createGenerationRequest(input, { dispatchTransport: transport });

    expect(second.batchId).toBe(first.batchId);
    expect(second.itemIds).toEqual(first.itemIds);
    expect(await getBalance(userId)).toBe(28);
    expect(await countGenerationItems(first.batchId)).toBe(2);

    const outboxRows = await getOutboxRowsForBatch(first.batchId);
    expect(outboxRows).toHaveLength(2);
    expect(outboxRows.every((row) => row.eventName === EVENT_NAME)).toBe(true);
    expect(outboxRows.every((row) => row.status === "delivered")).toBe(true);
    expect(events).toHaveLength(2);
    expect(new Set(events.map((event) => event.id))).toEqual(
      new Set(outboxRows.map((row) => `outbox:${row.id}`)),
    );
    expect(events).toEqual(
      expect.arrayContaining(
        outboxRows.map((row) =>
          expect.objectContaining({
            id: `outbox:${row.id}`,
            name: EVENT_NAME,
            data: expect.objectContaining({
              outboxId: row.id,
              batchId: first.batchId,
              itemId: row.payload.itemId,
              userId,
              prompt: input.prompt,
              aspectRatio: input.aspectRatio,
            }),
          }),
        ),
      ),
    );
  });

  it.each([
    ["blank prompt", { prompt: "   " }],
    ["overlong prompt", { prompt: "a".repeat(1001) }],
    ["zero count", { count: 0 }],
    ["five count", { count: 5 }],
    ["fractional count", { count: 1.5 }],
    ["unsupported ratio", { aspectRatio: "2:1" }],
    ["invalid idempotency key", { idempotencyKey: "not-a-uuid" }],
  ])("rejects %s without charging or writing a batch", async (_name, override) => {
    const userId = await createVerifiedUser();
    const { transport } = createCapturingTransport();

    await expect(
      createGenerationRequest(
        generationInput(userId, override as Partial<Parameters<typeof createGenerationRequest>[0]>),
        { dispatchTransport: transport },
      ),
    ).rejects.toThrow();

    expect(await getBalance(userId)).toBe(30);
    expect(await getBatchRows(userId)).toHaveLength(0);
  });

  it("rejects an unverified user with the standard error code", async () => {
    const userId = await createVerifiedUser({ emailVerified: false });
    const { transport } = createCapturingTransport();

    await expect(
      createGenerationRequest(generationInput(userId), { dispatchTransport: transport }),
    ).rejects.toBeInstanceOf(GenerationUnverifiedEmailError);

    expect(await getBalance(userId)).toBe(30);
    expect(await getBatchRows(userId)).toHaveLength(0);
  });

  it("does not charge or create rows when credits are insufficient", async () => {
    const userId = await createVerifiedUser({ balance: 1 });
    const { transport } = createCapturingTransport();

    await expect(
      createGenerationRequest(generationInput(userId, { count: 2 }), {
        dispatchTransport: transport,
      }),
    ).rejects.toBeInstanceOf(InsufficientCreditsError);

    expect(await getBalance(userId)).toBe(1);
    expect(await getBatchRows(userId)).toHaveLength(0);
  });

  it("serializes concurrent submissions and caps unfinished batches at two", async () => {
    const userId = await createVerifiedUser({ balance: 30 });
    const { transport } = createCapturingTransport();
    const inputs = [
      generationInput(userId, { count: 1 }),
      generationInput(userId, { count: 1 }),
      generationInput(userId, { count: 1 }),
    ];

    const attempts = await Promise.all(
      inputs.map((input) =>
        createGenerationRequest(input, { dispatchTransport: transport }).then(
          (result) => ({ status: "fulfilled" as const, input, result }),
          (reason: unknown) => ({ status: "rejected" as const, input, reason }),
        ),
      ),
    );

    const fulfilled = attempts.filter((attempt) => attempt.status === "fulfilled");
    const rejected = attempts.filter((attempt) => attempt.status === "rejected");
    expect(fulfilled).toHaveLength(2);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toBeInstanceOf(UnfinishedBatchLimitError);
    expect(await getBalance(userId)).toBe(28);
    expect(await getBatchRows(userId)).toHaveLength(2);

    const duplicate = await createGenerationRequest(fulfilled[0].input, {
      dispatchTransport: transport,
    });
    expect(duplicate.batchId).toBe(fulfilled[0].result.batchId);
    expect(await getBalance(userId)).toBe(28);
    expect(await getBatchRows(userId)).toHaveLength(2);
  });

  it("leaves failed deliveries pending and retries with an idempotent event ID", async () => {
    const userId = await createVerifiedUser();
    const failing = createCapturingTransport({ fail: true });
    const input = generationInput(userId, { count: 1 });

    const created = await createGenerationRequest(input, {
      dispatchTransport: failing.transport,
    });
    const [pending] = await getOutboxRowsForBatch(created.batchId);

    expect(pending).toMatchObject({
      status: "pending",
      attempts: 1,
      lastError: "dispatch_failed",
    });
    expect(pending.lastAttemptedAt).toBeInstanceOf(Date);
    expect(pending.lastError).not.toContain("RAW_TRANSPORT");
    expect(failing.events[0]?.id).toBe(`outbox:${pending.id}`);

    const retry = createCapturingTransport();
    const result = await dispatchPendingOutbox(4, {
      userId,
      transport: retry.transport,
    });

    expect(result).toEqual({ delivered: 1, failed: 0 });
    expect(retry.events[0]?.id).toBe(`outbox:${pending.id}`);
    const [delivered] = await db.select().from(outboxEvent).where(eq(outboxEvent.id, pending.id));
    expect(delivered).toMatchObject({
      status: "delivered",
      attempts: 2,
      lastError: null,
    });
    expect(delivered.dispatchedAt).toBeInstanceOf(Date);
  });

  it("dispatches only the requested user's pending rows and respects the limit", async () => {
    const firstUser = await createVerifiedUser();
    const secondUser = await createVerifiedUser();
    const { transport } = createCapturingTransport();
    const first = await createGenerationRequest(generationInput(firstUser, { count: 1 }), {
      dispatchTransport: transport,
    });
    const second = await createGenerationRequest(generationInput(secondUser, { count: 1 }), {
      dispatchTransport: transport,
    });

    const firstOutbox = (await getOutboxRowsForBatch(first.batchId))[0];
    const secondOutbox = (await getOutboxRowsForBatch(second.batchId))[0];
    await db
      .update(outboxEvent)
      .set({ status: "pending" })
      .where(eq(outboxEvent.id, firstOutbox.id));
    await db
      .update(outboxEvent)
      .set({ status: "pending" })
      .where(eq(outboxEvent.id, secondOutbox.id));

    const retry = createCapturingTransport();
    const result = await dispatchPendingOutbox(4, {
      userId: firstUser,
      transport: retry.transport,
    });

    expect(result).toEqual({ delivered: 1, failed: 0 });
    expect(retry.events.map((event) => event.id)).toEqual([`outbox:${firstOutbox.id}`]);
    const [firstAfter] = await db
      .select({ status: outboxEvent.status })
      .from(outboxEvent)
      .where(eq(outboxEvent.id, firstOutbox.id));
    const [secondAfter] = await db
      .select({ status: outboxEvent.status })
      .from(outboxEvent)
      .where(eq(outboxEvent.id, secondOutbox.id));
    expect(firstAfter.status).toBe("delivered");
    expect(secondAfter.status).toBe("pending");
  });
});

describe("generation status queries", () => {
  it("returns owner-scoped status, safe error codes, and work IDs", async () => {
    const userId = await createVerifiedUser();
    const otherUserId = await createVerifiedUser();
    const { transport } = createCapturingTransport();
    const created = await createGenerationRequest(
      generationInput(userId, {
        prompt: "Generation status prompt",
        count: 2,
      }),
      { dispatchTransport: transport },
    );
    const [firstItemId, secondItemId] = created.itemIds;

    await db
      .update(generationItem)
      .set({ status: "succeeded", completedAt: new Date(), updatedAt: new Date() })
      .where(eq(generationItem.id, firstItemId));
    const [createdWork] = await db
      .insert(work)
      .values({
        userId,
        itemId: firstItemId,
        objectKey: `works/${userId}/${firstItemId}.png`,
        prompt: "Generation status prompt",
        mimeType: "image/png",
        width: 1024,
        height: 1024,
        sizeBytes: 2048,
      })
      .returning({ id: work.id });
    await db
      .update(generationItem)
      .set({
        status: "failed",
        errorCode: "provider_rejected",
        errorMessage: "RAW_PROVIDER_RESPONSE_SECRET",
        updatedAt: new Date(),
      })
      .where(eq(generationItem.id, secondItemId));

    const status = await getGenerationBatchForUser(userId, created.batchId);

    expect(status).toMatchObject({
      batchId: created.batchId,
      status: "queued",
    });
    expect(status.items).toEqual(
      expect.arrayContaining([
        {
          itemId: firstItemId,
          status: "succeeded",
          errorCode: null,
          workId: createdWork.id,
        },
        {
          itemId: secondItemId,
          status: "failed",
          errorCode: "provider_rejected",
          workId: null,
        },
      ]),
    );
    expect(JSON.stringify(status)).not.toContain("RAW_PROVIDER_RESPONSE_SECRET");
    await expect(getGenerationBatchForUser(otherUserId, created.batchId)).rejects.toBeInstanceOf(
      GenerationBatchNotFoundError,
    );
  });

  it("maps unknown persisted item error codes to internal_error", async () => {
    const userId = await createVerifiedUser();
    const { transport } = createCapturingTransport();
    const created = await createGenerationRequest(generationInput(userId, { count: 1 }), {
      dispatchTransport: transport,
    });

    await db
      .update(generationItem)
      .set({
        status: "failed",
        errorCode: "RAW_DATABASE_VALUE",
        updatedAt: new Date(),
      })
      .where(eq(generationItem.id, created.itemIds[0]));

    const status = await getGenerationBatchForUser(userId, created.batchId);
    expect(status.items[0].errorCode).toBe("internal_error");
    expect(JSON.stringify(status)).not.toContain("RAW_DATABASE_VALUE");
  });
});
