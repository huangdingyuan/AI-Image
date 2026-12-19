// @vitest-environment node

import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { InsufficientCreditsError } from "@/server/credits/errors";
import {
  adjustUserCredits,
  chargeGeneration,
  grantWelcomeCredits,
  refundGenerationItem,
} from "@/server/credits/service";
import { db, pool } from "@/server/db/client";
import {
  adminAuditLog,
  creditTransaction,
  creditWallet,
  generationBatch,
  generationItem,
  user,
} from "@/server/db/schema";
import { resetDatabase } from "./helpers";

type TestUserOptions = {
  balance?: number;
  role?: "user" | "admin";
  disabled?: boolean;
};

async function createTestUser(options: TestUserOptions = {}) {
  const userId = randomUUID();
  await db.insert(user).values({
    id: userId,
    name: options.role === "admin" ? "Admin User" : "Test User",
    email: `${userId}@example.com`,
    emailVerified: true,
    role: options.role ?? "user",
    disabledAt: options.disabled ? new Date() : null,
  });

  if (options.balance !== undefined) {
    await db.insert(creditWallet).values({
      userId,
      balance: options.balance,
    });
  }

  return userId;
}

async function getBalance(userId: string) {
  const [wallet] = await db
    .select({ balance: creditWallet.balance })
    .from(creditWallet)
    .where(eq(creditWallet.userId, userId));
  return wallet?.balance;
}

function baseCharge(userId: string, idempotencyKey: string, count = 1) {
  return {
    userId,
    prompt: "A lighthouse in winter fog",
    count,
    idempotencyKey,
  };
}

async function createChargedBatch(startingBalance: number, count: number) {
  const userId = await createTestUser({ balance: startingBalance });
  const charged = await db.transaction((tx) =>
    chargeGeneration(tx, baseCharge(userId, `batch-${randomUUID()}`, count)),
  );
  return { userId, ...charged };
}

async function getBalanceForItem(itemId: string) {
  const [item] = await db
    .select({ userId: generationItem.userId })
    .from(generationItem)
    .where(eq(generationItem.id, itemId));
  if (!item) throw new Error("Generation item not found");
  return getBalance(item.userId);
}

async function markItemFailed(itemId: string) {
  await db
    .update(generationItem)
    .set({ status: "failed", updatedAt: new Date() })
    .where(eq(generationItem.id, itemId));
}

beforeAll(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await pool.end();
});

describe("credit ledger", () => {
  it("grants 30 credits exactly once", async () => {
    const userId = await createTestUser();

    const first = await db.transaction((tx) => grantWelcomeCredits(tx, userId));
    const second = await db.transaction((tx) => grantWelcomeCredits(tx, userId));

    expect([first, second]).toEqual([30, 30]);
    expect(await getBalance(userId)).toBe(30);

    const ledger = await db
      .select()
      .from(creditTransaction)
      .where(eq(creditTransaction.userId, userId));
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({
      type: "welcome_grant",
      amount: 30,
      balanceAfter: 30,
      idempotencyKey: `welcome:${userId}`,
    });
  });

  it("keeps a concurrent welcome grant idempotent", async () => {
    const userId = await createTestUser();

    const results = await Promise.all([
      db.transaction((tx) => grantWelcomeCredits(tx, userId)),
      db.transaction((tx) => grantWelcomeCredits(tx, userId)),
    ]);

    expect(results).toEqual([30, 30]);
    expect(await getBalance(userId)).toBe(30);
    const ledger = await db
      .select()
      .from(creditTransaction)
      .where(eq(creditTransaction.idempotencyKey, `welcome:${userId}`));
    expect(ledger).toHaveLength(1);
  });

  it("does not overspend under concurrent charges", async () => {
    const userId = await createTestUser({ balance: 1 });
    const attempts = await Promise.allSettled([
      db.transaction((tx) => chargeGeneration(tx, baseCharge(userId, "key-a"))),
      db.transaction((tx) => chargeGeneration(tx, baseCharge(userId, "key-b"))),
    ]);

    expect(attempts.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = attempts.find((result) => result.status === "rejected");
    expect(rejected?.status).toBe("rejected");
    if (rejected?.status === "rejected") {
      expect(rejected.reason).toBeInstanceOf(InsufficientCreditsError);
    }
    expect(await getBalance(userId)).toBe(0);
  });

  it("creates one batch, items, and consume entry for one credit per image", async () => {
    const userId = await createTestUser({ balance: 10 });
    const result = await db.transaction((tx) =>
      chargeGeneration(tx, baseCharge(userId, "four-images", 4)),
    );

    expect(result.itemIds).toHaveLength(4);
    expect(await getBalance(userId)).toBe(6);

    const [batch] = await db
      .select()
      .from(generationBatch)
      .where(eq(generationBatch.id, result.batchId));
    expect(batch).toMatchObject({ requestedCount: 4, cost: 4, status: "queued" });
    const items = await db
      .select()
      .from(generationItem)
      .where(eq(generationItem.batchId, result.batchId));
    expect(items).toHaveLength(4);
    const ledger = await db
      .select()
      .from(creditTransaction)
      .where(eq(creditTransaction.idempotencyKey, `consume:${result.batchId}`));
    expect(ledger).toEqual([
      expect.objectContaining({
        type: "generation_consume",
        amount: -4,
        balanceAfter: 6,
        referenceType: "generation_batch",
        referenceId: result.batchId,
      }),
    ]);
  });

  it("returns original batch and items for duplicate generation keys without charging again", async () => {
    const userId = await createTestUser({ balance: 4 });
    const input = baseCharge(userId, "same-key", 2);

    const attempts = await Promise.all([
      db.transaction((tx) => chargeGeneration(tx, input)),
      db.transaction((tx) => chargeGeneration(tx, input)),
    ]);

    expect(attempts[1]).toEqual(attempts[0]);
    expect(await getBalance(userId)).toBe(2);
    const batches = await db
      .select()
      .from(generationBatch)
      .where(
        and(
          eq(generationBatch.userId, userId),
          eq(generationBatch.idempotencyKey, input.idempotencyKey),
        ),
      );
    expect(batches).toHaveLength(1);
    const items = await db
      .select()
      .from(generationItem)
      .where(eq(generationItem.batchId, batches[0].id));
    expect(items).toHaveLength(2);
    const consumes = await db
      .select()
      .from(creditTransaction)
      .where(eq(creditTransaction.idempotencyKey, `consume:${batches[0].id}`));
    expect(consumes).toHaveLength(1);
  });

  it.each([0, 5, 1.5])("rejects an invalid generation count of %s", async (count) => {
    const userId = await createTestUser({ balance: 10 });

    await expect(
      db.transaction((tx) => chargeGeneration(tx, baseCharge(userId, `invalid-${count}`, count))),
    ).rejects.toThrow();

    expect(await getBalance(userId)).toBe(10);
    const batches = await db
      .select()
      .from(generationBatch)
      .where(eq(generationBatch.userId, userId));
    expect(batches).toHaveLength(0);
  });

  it("refunds a failed item once", async () => {
    const { itemIds } = await createChargedBatch(30, 1);
    await markItemFailed(itemIds[0]);

    const first = await db.transaction((tx) => refundGenerationItem(tx, itemIds[0]));
    const second = await db.transaction((tx) => refundGenerationItem(tx, itemIds[0]));

    expect([first, second]).toEqual(["refunded", "already_refunded"]);
    expect(await getBalanceForItem(itemIds[0])).toBe(30);

    const ledger = await db
      .select()
      .from(creditTransaction)
      .where(eq(creditTransaction.idempotencyKey, `refund:${itemIds[0]}`));
    expect(ledger).toEqual([
      expect.objectContaining({
        type: "generation_refund",
        amount: 1,
        balanceAfter: 30,
        referenceType: "generation_item",
        referenceId: itemIds[0],
      }),
    ]);
    const [item] = await db.select().from(generationItem).where(eq(generationItem.id, itemIds[0]));
    expect(item.refundedAt).toBeInstanceOf(Date);
  });

  it.each(["queued", "processing", "succeeded"] as const)(
    "rejects refunding a %s item without changing credit or item state",
    async (status) => {
      const { userId, batchId, itemIds } = await createChargedBatch(30, 1);
      const itemId = itemIds[0];
      await db
        .update(generationItem)
        .set({
          status,
          completedAt: status === "succeeded" ? new Date() : null,
          updatedAt: new Date(),
        })
        .where(eq(generationItem.id, itemId));

      await expect(db.transaction((tx) => refundGenerationItem(tx, itemId))).rejects.toMatchObject({
        code: "generation_item_not_failed",
      });

      expect(await getBalance(userId)).toBe(29);
      const refunds = await db
        .select()
        .from(creditTransaction)
        .where(eq(creditTransaction.idempotencyKey, `refund:${itemId}`));
      expect(refunds).toHaveLength(0);
      const [item] = await db.select().from(generationItem).where(eq(generationItem.id, itemId));
      expect(item).toMatchObject({ status, refundedAt: null });
      const [batch] = await db
        .select({ status: generationBatch.status })
        .from(generationBatch)
        .where(eq(generationBatch.id, batchId));
      expect(batch.status).toBe("queued");
    },
  );

  it("keeps concurrent refunds for the same item idempotent", async () => {
    const { itemIds } = await createChargedBatch(30, 1);
    await markItemFailed(itemIds[0]);

    const results = await Promise.all([
      db.transaction((tx) => refundGenerationItem(tx, itemIds[0])),
      db.transaction((tx) => refundGenerationItem(tx, itemIds[0])),
    ]);

    expect(results.sort()).toEqual(["already_refunded", "refunded"]);
    expect(await getBalanceForItem(itemIds[0])).toBe(30);
    const refunds = await db
      .select()
      .from(creditTransaction)
      .where(eq(creditTransaction.idempotencyKey, `refund:${itemIds[0]}`));
    expect(refunds).toHaveLength(1);
  });

  it("updates aggregate batch state after a partial failure refund", async () => {
    const { batchId, itemIds } = await createChargedBatch(30, 2);
    await db
      .update(generationItem)
      .set({ status: "succeeded", completedAt: new Date(), updatedAt: new Date() })
      .where(eq(generationItem.id, itemIds[0]));
    await markItemFailed(itemIds[1]);

    await db.transaction((tx) => refundGenerationItem(tx, itemIds[1]));

    const [batch] = await db.select().from(generationBatch).where(eq(generationBatch.id, batchId));
    expect(batch.status).toBe("partially_failed");
    expect(batch.completedAt).toBeInstanceOf(Date);
  });

  it("records an idempotent audited admin adjustment", async () => {
    const actorId = await createTestUser({ role: "admin" });
    const userId = await createTestUser({ balance: 5 });
    const idempotencyKey = randomUUID();
    const input = {
      actorId,
      userId,
      amount: 10,
      reason: "beta support",
      idempotencyKey,
    };

    const first = await db.transaction((tx) => adjustUserCredits(tx, input));
    const second = await db.transaction((tx) => adjustUserCredits(tx, input));

    expect([first, second]).toEqual([15, 15]);
    expect(await getBalance(userId)).toBe(15);
    const ledger = await db
      .select()
      .from(creditTransaction)
      .where(eq(creditTransaction.idempotencyKey, idempotencyKey));
    expect(ledger).toEqual([
      expect.objectContaining({
        userId,
        type: "admin_adjust",
        amount: 10,
        balanceAfter: 15,
        referenceType: "admin_adjust",
        referenceId: userId,
      }),
    ]);
    const audit = await db.select().from(adminAuditLog).where(eq(adminAuditLog.actorId, actorId));
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: "credit.adjust",
      targetType: "user",
      targetId: userId,
      reason: "beta support",
    });
  });

  it("rejects adjustments that would make the balance negative", async () => {
    const actorId = await createTestUser({ role: "admin" });
    const userId = await createTestUser({ balance: 3 });
    const idempotencyKey = randomUUID();

    await expect(
      db.transaction((tx) =>
        adjustUserCredits(tx, {
          actorId,
          userId,
          amount: -4,
          reason: "correction",
          idempotencyKey,
        }),
      ),
    ).rejects.toBeInstanceOf(InsufficientCreditsError);

    expect(await getBalance(userId)).toBe(3);
    const ledger = await db
      .select()
      .from(creditTransaction)
      .where(eq(creditTransaction.idempotencyKey, idempotencyKey));
    const audit = await db.select().from(adminAuditLog).where(eq(adminAuditLog.actorId, actorId));
    expect(ledger).toHaveLength(0);
    expect(audit).toHaveLength(0);
  });

  it("requires an active admin actor for adjustments", async () => {
    const nonAdminId = await createTestUser();
    const disabledAdminId = await createTestUser({ role: "admin", disabled: true });
    const userId = await createTestUser({ balance: 5 });

    for (const actorId of [nonAdminId, disabledAdminId]) {
      await expect(
        db.transaction((tx) =>
          adjustUserCredits(tx, {
            actorId,
            userId,
            amount: 1,
            reason: "support",
            idempotencyKey: randomUUID(),
          }),
        ),
      ).rejects.toThrow("FORBIDDEN");
    }

    expect(await getBalance(userId)).toBe(5);
    const ledger = await db
      .select()
      .from(creditTransaction)
      .where(eq(creditTransaction.userId, userId));
    expect(ledger).toHaveLength(0);
  });

  it("requires a non-empty reason and a UUID adjustment key", async () => {
    const actorId = await createTestUser({ role: "admin" });
    const userId = await createTestUser({ balance: 5 });

    await expect(
      db.transaction((tx) =>
        adjustUserCredits(tx, {
          actorId,
          userId,
          amount: 1,
          reason: " ",
          idempotencyKey: randomUUID(),
        }),
      ),
    ).rejects.toThrow();
    await expect(
      db.transaction((tx) =>
        adjustUserCredits(tx, {
          actorId,
          userId,
          amount: 1,
          reason: "support",
          idempotencyKey: "not-a-uuid",
        }),
      ),
    ).rejects.toThrow();

    expect(await getBalance(userId)).toBe(5);
  });
});
