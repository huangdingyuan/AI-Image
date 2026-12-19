// @vitest-environment node

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteAccountForUser, updateAccountLocale } from "@/server/account/service";
import { db, pool } from "@/server/db/client";
import {
  account,
  creditTransaction,
  creditWallet,
  generationBatch,
  generationItem,
  outboxEvent,
  session,
  user,
  work,
} from "@/server/db/schema";
import { deleteWorkForUser, getWorkForUser, listWorksForUser } from "@/server/works/service";
import { resetDatabase } from "./helpers";

beforeAll(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await pool.end();
});

async function createVerifiedUser() {
  const id = randomUUID();
  const email = `works-${id}@example.com`;
  await db.insert(user).values({
    id,
    name: "Works Owner",
    email,
    emailVerified: true,
  });
  return { id, email };
}

async function createStoredWork(ownerId: string, options: { createdAt?: Date } = {}) {
  const batchId = randomUUID();
  const itemId = randomUUID();
  const workId = randomUUID();
  const createdAt = options.createdAt ?? new Date();

  await db.insert(generationBatch).values({
    id: batchId,
    userId: ownerId,
    prompt: "A quiet gallery wall",
    requestedCount: 1,
    cost: 1,
    idempotencyKey: randomUUID(),
    status: "completed",
    createdAt,
    completedAt: createdAt,
    updatedAt: createdAt,
  });
  await db.insert(generationItem).values({
    id: itemId,
    batchId,
    userId: ownerId,
    provider: "qwen",
    model: "qwen-image",
    providerTaskId: "RAW_PROVIDER_TASK_ID",
    status: "succeeded",
    objectKey: `works/${ownerId}/${itemId}.png`,
    errorCode: "RAW_PROVIDER_CODE",
    errorMessage: "RAW_PROVIDER_ERROR_MESSAGE",
    completedAt: createdAt,
    createdAt,
    updatedAt: createdAt,
  });
  await db.insert(work).values({
    id: workId,
    userId: ownerId,
    itemId,
    objectKey: `works/${ownerId}/${itemId}.png`,
    prompt: "A quiet gallery wall",
    mimeType: "image/png",
    width: 1024,
    height: 1024,
    sizeBytes: 2048,
    createdAt,
    updatedAt: createdAt,
  });

  return { id: workId, batchId, itemId };
}

describe("private works access", () => {
  it("prevents a user from reading another user's work", async () => {
    const owner = await createVerifiedUser();
    const other = await createVerifiedUser();
    const stored = await createStoredWork(owner.id);

    await expect(getWorkForUser(other.id, stored.id)).rejects.toThrow("FORBIDDEN");
  });

  it("lists only the owner's history with cursor pagination and safe fields", async () => {
    const owner = await createVerifiedUser();
    const other = await createVerifiedUser();
    const older = await createStoredWork(owner.id, {
      createdAt: new Date("2026-12-18T10:00:00.000Z"),
    });
    const newer = await createStoredWork(owner.id, {
      createdAt: new Date("2026-12-19T10:00:00.000Z"),
    });
    await createStoredWork(other.id, {
      createdAt: new Date("2026-12-20T10:00:00.000Z"),
    });

    const firstPage = await listWorksForUser(owner.id, { limit: 1 });

    expect(firstPage.batches).toHaveLength(1);
    expect(firstPage.batches[0]).toMatchObject({
      batchId: newer.batchId,
      status: "completed",
      prompt: "A quiet gallery wall",
      requestedCount: 1,
      items: [
        {
          itemId: newer.itemId,
          status: "succeeded",
          errorCode: "internal_error",
          refunded: false,
          work: {
            id: newer.id,
            mimeType: "image/png",
            width: 1024,
            height: 1024,
          },
        },
      ],
    });
    expect(firstPage.nextCursor).toEqual(expect.any(String));

    const secondPage = await listWorksForUser(owner.id, {
      limit: 1,
      cursor: firstPage.nextCursor,
    });
    expect(secondPage.batches.map((batch) => batch.batchId)).toEqual([older.batchId]);
    expect(secondPage.nextCursor).toBeNull();

    const serialized = JSON.stringify([firstPage, secondPage]);
    expect(serialized).not.toContain("RAW_PROVIDER_TASK_ID");
    expect(serialized).not.toContain("RAW_PROVIDER_ERROR_MESSAGE");
    expect(serialized).not.toContain("RAW_PROVIDER_CODE");
    expect(serialized).not.toContain("works/");
  });

  it("rejects cursors reused under a different status filter", async () => {
    const owner = await createVerifiedUser();
    await createStoredWork(owner.id, {
      createdAt: new Date("2026-12-18T10:00:00.000Z"),
    });
    await createStoredWork(owner.id, {
      createdAt: new Date("2026-12-19T10:00:00.000Z"),
    });

    const allPage = await listWorksForUser(owner.id, { limit: 1 });
    expect(allPage.nextCursor).toEqual(expect.any(String));
    await expect(
      listWorksForUser(owner.id, {
        limit: 1,
        status: "failed",
        cursor: allPage.nextCursor,
      }),
    ).rejects.toThrow("INVALID_QUERY");

    const completedPage = await listWorksForUser(owner.id, {
      limit: 1,
      status: "completed",
    });
    expect(completedPage.nextCursor).toEqual(expect.any(String));
    await expect(
      listWorksForUser(owner.id, {
        limit: 1,
        status: "completed",
        cursor: completedPage.nextCursor,
      }),
    ).resolves.toMatchObject({ nextCursor: null });
    await expect(
      listWorksForUser(owner.id, {
        limit: 1,
        cursor: completedPage.nextCursor,
      }),
    ).rejects.toThrow("INVALID_QUERY");
  });

  it("soft-deletes only an owner's work and makes it unavailable", async () => {
    const owner = await createVerifiedUser();
    const other = await createVerifiedUser();
    const stored = await createStoredWork(owner.id);

    await expect(deleteWorkForUser(other.id, stored.id)).rejects.toThrow("FORBIDDEN");
    const deleted = await deleteWorkForUser(owner.id, stored.id);
    expect(deleted).toEqual({ id: stored.id, deleted: true });

    const [row] = await db.select().from(work).where(eq(work.id, stored.id));
    expect(row?.deletedAt).toBeInstanceOf(Date);
    await expect(getWorkForUser(owner.id, stored.id)).rejects.toThrow("WORK_UNAVAILABLE");
  });
});

describe("account deletion", () => {
  it("updates only the owner's locale with the supported values", async () => {
    const owner = await createVerifiedUser();
    const other = await createVerifiedUser();

    await expect(
      updateAccountLocale({ userId: owner.id, locale: "fr" as never }),
    ).rejects.toThrow();
    await expect(updateAccountLocale({ userId: owner.id, locale: "en" })).resolves.toEqual({
      locale: "en",
    });

    const [updated] = await db.select().from(user).where(eq(user.id, owner.id));
    const [untouched] = await db.select().from(user).where(eq(user.id, other.id));
    expect(updated?.locale).toBe("en");
    expect(untouched?.locale).toBe("zh-CN");
  });

  it("cancels active work, refunds once, anonymizes identity, and removes sessions", async () => {
    const owner = await createVerifiedUser();
    const batchId = randomUUID();
    const activeItemId = randomUUID();
    const completedItemId = randomUUID();
    const completedWorkId = randomUUID();
    const accountId = randomUUID();
    const sessionId = randomUUID();
    const now = new Date();

    await db.insert(creditWallet).values({ userId: owner.id, balance: 10 });
    await db.insert(account).values({
      id: accountId,
      accountId: owner.id,
      providerId: "credential",
      userId: owner.id,
      password: "hashed-password",
    });
    await db.insert(session).values({
      id: sessionId,
      userId: owner.id,
      token: `session-${sessionId}`,
      expiresAt: new Date(now.getTime() + 60_000),
    });
    await db.insert(generationBatch).values({
      id: batchId,
      userId: owner.id,
      prompt: "Account deletion batch",
      requestedCount: 2,
      cost: 2,
      idempotencyKey: randomUUID(),
      status: "processing",
    });
    await db.insert(generationItem).values([
      {
        id: activeItemId,
        batchId,
        userId: owner.id,
        provider: "qwen",
        model: "qwen-image",
        status: "processing",
      },
      {
        id: completedItemId,
        batchId,
        userId: owner.id,
        provider: "qwen",
        model: "qwen-image",
        status: "succeeded",
      },
    ]);
    await db.insert(work).values({
      id: completedWorkId,
      userId: owner.id,
      itemId: completedItemId,
      objectKey: `works/${owner.id}/${completedItemId}.png`,
      prompt: "Account deletion batch",
      mimeType: "image/png",
      width: 512,
      height: 512,
      sizeBytes: 1024,
    });

    await expect(
      deleteAccountForUser({
        userId: owner.id,
        confirmationEmail: "wrong@example.com",
        sessionCreatedAt: now,
      }),
    ).rejects.toThrow("CONFIRMATION_MISMATCH");

    await expect(
      deleteAccountForUser({
        userId: owner.id,
        confirmationEmail: owner.email,
        sessionCreatedAt: new Date(now.getTime() - 16 * 60 * 1000),
        now,
      }),
    ).rejects.toThrow("RECENT_AUTH_REQUIRED");

    const result = await deleteAccountForUser({
      userId: owner.id,
      confirmationEmail: owner.email,
      sessionCreatedAt: now,
      now,
    });
    expect(result).toEqual({ deleted: true });

    const [deletedUser] = await db.select().from(user).where(eq(user.id, owner.id));
    expect(deletedUser).toMatchObject({
      name: "Deleted account",
      emailVerified: false,
      role: "user",
      image: null,
    });
    expect(deletedUser?.disabledAt).toBeInstanceOf(Date);
    expect(deletedUser?.email).not.toBe(owner.email);
    expect(deletedUser?.email).toMatch(/@deleted\.invalid$/);

    const [deletedAccount] = await db.select().from(account).where(eq(account.id, accountId));
    expect(deletedAccount?.password).toBeNull();
    expect(deletedAccount?.providerId).not.toBe("credential");
    expect(deletedAccount?.accountId).not.toBe(owner.id);

    const sessions = await db.select().from(session).where(eq(session.userId, owner.id));
    expect(sessions).toHaveLength(0);

    const [cancelledItem] = await db
      .select()
      .from(generationItem)
      .where(eq(generationItem.id, activeItemId));
    expect(cancelledItem?.status).toBe("failed");
    expect(cancelledItem?.refundedAt).toBeInstanceOf(Date);

    const [deletedWork] = await db.select().from(work).where(eq(work.id, completedWorkId));
    expect(deletedWork?.deletedAt).toBeInstanceOf(Date);

    const [wallet] = await db.select().from(creditWallet).where(eq(creditWallet.userId, owner.id));
    expect(wallet?.balance).toBe(11);
    const refunds = await db
      .select()
      .from(creditTransaction)
      .where(eq(creditTransaction.userId, owner.id));
    expect(refunds).toHaveLength(1);
    expect(refunds[0]).toMatchObject({
      type: "generation_refund",
      amount: 1,
      referenceId: activeItemId,
    });

    const cleanupEvents = await db
      .select()
      .from(outboxEvent)
      .where(eq(outboxEvent.eventName, "work/cleanup"));
    expect(cleanupEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          payload: expect.objectContaining({ userId: owner.id }),
        }),
      ]),
    );
  });
});
