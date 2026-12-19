import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { PRODUCT_RULES } from "@/config/product";
import { chargeGeneration } from "@/server/credits/service";
import { db } from "@/server/db/client";
import { generationBatch, generationItem, outboxEvent, user } from "@/server/db/schema";
import { dispatchPendingOutbox, type OutboxTransport } from "@/server/outbox/service";
import {
  GenerationAuthorizationError,
  GenerationUnverifiedEmailError,
  UnfinishedBatchLimitError,
} from "./errors";
import { generationRequestSchema, type GenerationRequestInput } from "./validation";

export const GENERATION_ITEM_REQUESTED_EVENT = "generation/item.requested";

export type GenerationRequestDependencies = {
  dispatchTransport?: OutboxTransport;
  now?: () => Date;
};

export async function createGenerationRequest(
  input: GenerationRequestInput,
  deps: GenerationRequestDependencies = {},
) {
  const parsed = generationRequestSchema.parse(input);

  const committed = await db.transaction(async (tx) => {
    await tx.execute(sql`select id from "user" where id = ${parsed.userId} for update`);
    const [account] = await tx
      .select({
        emailVerified: user.emailVerified,
        disabledAt: user.disabledAt,
      })
      .from(user)
      .where(eq(user.id, parsed.userId))
      .limit(1);

    if (!account || account.disabledAt !== null) {
      throw new GenerationAuthorizationError();
    }
    if (!account.emailVerified) {
      throw new GenerationUnverifiedEmailError();
    }

    const [existingBatch] = await tx
      .select({ id: generationBatch.id })
      .from(generationBatch)
      .where(
        and(
          eq(generationBatch.userId, parsed.userId),
          eq(generationBatch.idempotencyKey, parsed.idempotencyKey),
        ),
      )
      .limit(1);

    if (existingBatch) {
      const existingItems = await tx
        .select({ id: generationItem.id })
        .from(generationItem)
        .where(eq(generationItem.batchId, existingBatch.id))
        .orderBy(asc(generationItem.id));
      return {
        result: {
          batchId: existingBatch.id,
          itemIds: existingItems.map((item) => item.id),
        },
        created: false,
      };
    }

    const unfinished = await tx
      .select({ id: generationBatch.id })
      .from(generationBatch)
      .where(
        and(
          eq(generationBatch.userId, parsed.userId),
          inArray(generationBatch.status, ["queued", "processing"]),
        ),
      )
      .limit(2);
    if (unfinished.length >= 2) {
      throw new UnfinishedBatchLimitError();
    }

    const charged = await chargeGeneration(tx, {
      userId: parsed.userId,
      prompt: parsed.prompt,
      count: parsed.count,
      idempotencyKey: parsed.idempotencyKey,
    });

    const events = charged.itemIds.map((itemId) => {
      const id = randomUUID();
      return {
        id,
        eventName: GENERATION_ITEM_REQUESTED_EVENT,
        payload: {
          outboxId: id,
          batchId: charged.batchId,
          itemId,
          userId: parsed.userId,
          prompt: parsed.prompt,
          aspectRatio: parsed.aspectRatio,
        },
      };
    });
    await tx.insert(outboxEvent).values(events);

    return { result: charged, created: true };
  });

  if (committed.created) {
    try {
      await dispatchPendingOutbox(PRODUCT_RULES.maxImagesPerBatch, {
        userId: parsed.userId,
        transport: deps.dispatchTransport,
        now: deps.now,
      });
    } catch {
      // The generation and outbox rows are already committed; reconciliation retries delivery.
    }
  }

  return committed.result;
}
