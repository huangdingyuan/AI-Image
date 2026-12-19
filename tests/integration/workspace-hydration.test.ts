// @vitest-environment node

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, pool } from "@/server/db/client";
import {
  creditWallet,
  generationBatch,
  generationItem,
  outboxEvent,
  user,
  work,
} from "@/server/db/schema";
import { getWorkspaceHydrationForUser } from "@/server/workspace/queries";
import { resetDatabase } from "./helpers";

beforeAll(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await pool.end();
});

async function createUser() {
  const id = randomUUID();
  await db.insert(user).values({
    id,
    name: "Workspace User",
    email: `${id}@example.com`,
    emailVerified: true,
  });
  await db.insert(creditWallet).values({ userId: id, balance: 27 });
  return id;
}

describe("workspace hydration query", () => {
  it("returns owner-scoped credits, active batches, safe item errors, and recent works", async () => {
    const userId = await createUser();
    const otherUserId = await createUser();
    const activeBatchId = randomUUID();
    const completedBatchId = randomUUID();
    const otherBatchId = randomUUID();
    const succeededItemId = randomUUID();
    const failedItemId = randomUUID();
    const deletedItemId = randomUUID();
    const otherItemId = randomUUID();
    const recentWorkId = randomUUID();
    const deletedWorkId = randomUUID();
    const otherWorkId = randomUUID();

    await db.insert(generationBatch).values([
      {
        id: activeBatchId,
        userId,
        prompt: "Active gallery batch",
        requestedCount: 3,
        cost: 3,
        idempotencyKey: randomUUID(),
        status: "processing",
      },
      {
        id: completedBatchId,
        userId,
        prompt: "Completed gallery batch",
        requestedCount: 1,
        cost: 1,
        idempotencyKey: randomUUID(),
        status: "completed",
      },
      {
        id: otherBatchId,
        userId: otherUserId,
        prompt: "Other user batch",
        requestedCount: 1,
        cost: 1,
        idempotencyKey: randomUUID(),
        status: "processing",
      },
    ]);
    await db.insert(outboxEvent).values({
      eventName: "generation/item.requested",
      payload: {
        batchId: activeBatchId,
        itemId: succeededItemId,
        aspectRatio: "16:9",
      },
      status: "delivered",
    });
    await db.insert(generationItem).values([
      {
        id: succeededItemId,
        batchId: activeBatchId,
        userId,
        provider: "qwen",
        model: "qwen-image",
        status: "succeeded",
      },
      {
        id: failedItemId,
        batchId: activeBatchId,
        userId,
        provider: "qwen",
        model: "qwen-image",
        status: "failed",
        errorCode: "RAW_PROVIDER_SECRET",
      },
      {
        id: deletedItemId,
        batchId: activeBatchId,
        userId,
        provider: "qwen",
        model: "qwen-image",
        status: "succeeded",
      },
      {
        id: otherItemId,
        batchId: otherBatchId,
        userId: otherUserId,
        provider: "qwen",
        model: "qwen-image",
        status: "succeeded",
      },
    ]);
    await db.insert(work).values([
      {
        id: recentWorkId,
        userId,
        itemId: succeededItemId,
        objectKey: `works/${userId}/${succeededItemId}.png`,
        prompt: "Recent visible work",
        mimeType: "image/png",
        width: 1024,
        height: 576,
        sizeBytes: 2048,
      },
      {
        id: otherWorkId,
        userId: otherUserId,
        itemId: otherItemId,
        objectKey: `works/${otherUserId}/other.png`,
        prompt: "Other user work",
        mimeType: "image/png",
        width: 512,
        height: 512,
        sizeBytes: 1024,
      },
      {
        id: deletedWorkId,
        userId,
        itemId: deletedItemId,
        objectKey: `works/${userId}/${deletedItemId}.png`,
        prompt: "Deleted work",
        mimeType: "image/png",
        width: 1024,
        height: 1024,
        sizeBytes: 2048,
        deletedAt: new Date(),
      },
    ]);

    const hydration = await getWorkspaceHydrationForUser(userId);

    expect(hydration.credits).toBe(27);
    expect(hydration.activeBatches).toHaveLength(1);
    expect(hydration.activeBatches[0]).toMatchObject({
      batchId: activeBatchId,
      status: "processing",
      requestedCount: 3,
      prompt: "Active gallery batch",
      aspectRatio: "16:9",
    });
    expect(hydration.activeBatches[0]?.items).toEqual(
      expect.arrayContaining([
        {
          itemId: succeededItemId,
          status: "succeeded",
          errorCode: null,
          workId: recentWorkId,
        },
        {
          itemId: failedItemId,
          status: "failed",
          errorCode: "internal_error",
          workId: null,
        },
        {
          itemId: deletedItemId,
          status: "succeeded",
          errorCode: null,
          workId: null,
        },
      ]),
    );
    expect(hydration.recentWorks.map((item) => item.id)).not.toContain(deletedWorkId);
    expect(hydration.recentWorks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: recentWorkId,
          prompt: "Recent visible work",
          width: 1024,
          height: 576,
        }),
      ]),
    );
    expect(JSON.stringify(hydration)).not.toContain("Other user");
    expect(JSON.stringify(hydration)).not.toContain("RAW_PROVIDER_SECRET");
    expect(JSON.stringify(hydration)).not.toContain("works/");
  });
});
