import { and, asc, eq, gte, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { PRODUCT_RULES } from "@/config/product";
import { db } from "@/server/db/client";
import type { DbTransaction } from "@/server/db/types";
import {
  adminAuditLog,
  creditTransaction,
  creditWallet,
  generationBatch,
  generationItem,
  user,
} from "@/server/db/schema";
import {
  CreditAccountNotFoundError,
  CreditAuthorizationError,
  CreditIdempotencyConflictError,
  GenerationItemNotFailedError,
  GenerationItemNotFoundError,
  InsufficientCreditsError,
} from "./errors";

const chargeGenerationSchema = z.object({
  userId: z.string().trim().min(1),
  prompt: z.string().trim().min(1).max(PRODUCT_RULES.maxPromptLength),
  templateSnapshot: z.unknown().optional(),
  count: z.number().int().min(1).max(PRODUCT_RULES.maxImagesPerBatch),
  idempotencyKey: z.string().trim().min(1).max(255),
  provider: z.string().trim().min(1).optional(),
  model: z.string().trim().min(1).optional(),
});

const adjustUserCreditsSchema = z.object({
  actorId: z.string().trim().min(1),
  userId: z.string().trim().min(1),
  amount: z.number().int().min(-1000).max(1000),
  reason: z.string().trim().min(3).max(500),
  idempotencyKey: z.uuid(),
});

export type ChargeGenerationInput = z.input<typeof chargeGenerationSchema>;
export type AdjustUserCreditsInput = z.input<typeof adjustUserCreditsSchema>;

async function requireActiveAdmin(tx: DbTransaction, actorId: string) {
  const [actor] = await tx
    .select({ role: user.role, disabledAt: user.disabledAt })
    .from(user)
    .where(eq(user.id, actorId))
    .limit(1);

  if (!actor || actor.role !== "admin" || actor.disabledAt !== null) {
    throw new CreditAuthorizationError();
  }
}

async function lockIdempotencyKey(tx: DbTransaction, idempotencyKey: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${idempotencyKey}, 0))`);
}

async function incrementWallet(tx: DbTransaction, userId: string, amount: number): Promise<number> {
  const [created] = await tx
    .insert(creditWallet)
    .values({ userId, balance: amount })
    .onConflictDoNothing({ target: creditWallet.userId })
    .returning({ balance: creditWallet.balance });

  if (created) return created.balance;

  const [updated] = await tx
    .update(creditWallet)
    .set({
      balance: sql`${creditWallet.balance} + ${amount}`,
      updatedAt: new Date(),
    })
    .where(eq(creditWallet.userId, userId))
    .returning({ balance: creditWallet.balance });

  if (!updated) throw new CreditAccountNotFoundError();
  return updated.balance;
}

async function aggregateBatchState(tx: DbTransaction, batchId: string) {
  const items = await tx
    .select({ status: generationItem.status })
    .from(generationItem)
    .where(eq(generationItem.batchId, batchId));

  const hasSucceeded = items.some((item) => item.status === "succeeded");
  const hasFailed = items.some((item) => item.status === "failed");
  const allTerminal = items.every(
    (item) => item.status === "succeeded" || item.status === "failed",
  );
  const now = new Date();

  if (allTerminal) {
    const status =
      hasSucceeded && hasFailed ? "partially_failed" : hasFailed ? "failed" : "completed";
    await tx
      .update(generationBatch)
      .set({ status, completedAt: now, updatedAt: now })
      .where(eq(generationBatch.id, batchId));
    return;
  }

  const hasStarted = items.some((item) =>
    ["submitting", "processing", "finalizing"].includes(item.status),
  );
  await tx
    .update(generationBatch)
    .set({ status: hasStarted ? "processing" : "queued", updatedAt: now })
    .where(eq(generationBatch.id, batchId));
}

export async function grantWelcomeCredits(tx: DbTransaction, userId: string): Promise<number> {
  const idempotencyKey = `welcome:${userId}`;
  await lockIdempotencyKey(tx, idempotencyKey);

  const [existing] = await tx
    .select({ balanceAfter: creditTransaction.balanceAfter })
    .from(creditTransaction)
    .where(eq(creditTransaction.idempotencyKey, idempotencyKey))
    .limit(1);
  if (existing) {
    return existing.balanceAfter;
  }

  const balance = await incrementWallet(tx, userId, PRODUCT_RULES.welcomeCredits);
  await tx.insert(creditTransaction).values({
    userId,
    type: "welcome_grant",
    amount: PRODUCT_RULES.welcomeCredits,
    balanceAfter: balance,
    referenceType: "user",
    referenceId: userId,
    idempotencyKey,
  });
  return balance;
}

export async function grantWelcomeCreditsForVerifiedUser(userId: string): Promise<number> {
  return db.transaction(async (tx) => {
    const [account] = await tx
      .select({
        emailVerified: user.emailVerified,
        disabledAt: user.disabledAt,
      })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1)
      .for("update");

    if (!account || !account.emailVerified || account.disabledAt !== null) {
      throw new CreditAuthorizationError();
    }
    await grantWelcomeCredits(tx, userId);
    const [wallet] = await tx
      .select({ balance: creditWallet.balance })
      .from(creditWallet)
      .where(eq(creditWallet.userId, userId))
      .limit(1);
    if (!wallet) throw new CreditAccountNotFoundError();
    return wallet.balance;
  });
}

export async function chargeGeneration(
  tx: DbTransaction,
  input: ChargeGenerationInput,
): Promise<{ batchId: string; itemIds: string[] }> {
  const parsed = chargeGenerationSchema.parse(input);
  const cost = parsed.count * PRODUCT_RULES.creditCostPerImage;

  const [batch] = await tx
    .insert(generationBatch)
    .values({
      userId: parsed.userId,
      prompt: parsed.prompt,
      templateSnapshot: parsed.templateSnapshot ?? null,
      requestedCount: parsed.count,
      cost,
      idempotencyKey: parsed.idempotencyKey,
      status: "queued",
    })
    .onConflictDoNothing({
      target: [generationBatch.userId, generationBatch.idempotencyKey],
    })
    .returning({ id: generationBatch.id });

  if (!batch) {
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
    if (!existingBatch) throw new CreditIdempotencyConflictError();

    const existingItems = await tx
      .select({ id: generationItem.id })
      .from(generationItem)
      .where(eq(generationItem.batchId, existingBatch.id))
      .orderBy(asc(generationItem.id));
    return {
      batchId: existingBatch.id,
      itemIds: existingItems.map((item) => item.id),
    };
  }

  const [wallet] = await tx
    .update(creditWallet)
    .set({
      balance: sql`${creditWallet.balance} - ${cost}`,
      updatedAt: new Date(),
    })
    .where(and(eq(creditWallet.userId, parsed.userId), gte(creditWallet.balance, cost)))
    .returning({ balance: creditWallet.balance });
  if (!wallet) throw new InsufficientCreditsError();

  const createdItems = await tx
    .insert(generationItem)
    .values(
      Array.from({ length: parsed.count }, () => ({
        batchId: batch.id,
        userId: parsed.userId,
        provider: parsed.provider ?? "qwen",
        model: parsed.model ?? "qwen-image",
        status: "queued" as const,
      })),
    )
    .returning({ id: generationItem.id });
  const itemIds = createdItems.map((item) => item.id).sort();

  await tx.insert(creditTransaction).values({
    userId: parsed.userId,
    type: "generation_consume",
    amount: -cost,
    balanceAfter: wallet.balance,
    referenceType: "generation_batch",
    referenceId: batch.id,
    idempotencyKey: `consume:${batch.id}`,
  });

  return { batchId: batch.id, itemIds };
}

export async function refundGenerationItem(
  tx: DbTransaction,
  itemId: string,
): Promise<"refunded" | "already_refunded"> {
  const parsedItemId = z.uuid().parse(itemId);
  const idempotencyKey = `refund:${parsedItemId}`;
  const [existingLedger] = await tx
    .select({ id: creditTransaction.id })
    .from(creditTransaction)
    .where(eq(creditTransaction.idempotencyKey, idempotencyKey))
    .limit(1);
  if (existingLedger) return "already_refunded";

  const now = new Date();
  const [item] = await tx
    .update(generationItem)
    .set({ refundedAt: now, updatedAt: now })
    .where(
      and(
        eq(generationItem.id, parsedItemId),
        eq(generationItem.status, "failed"),
        isNull(generationItem.refundedAt),
      ),
    )
    .returning({
      userId: generationItem.userId,
      batchId: generationItem.batchId,
    });

  if (!item) {
    const [existingItem] = await tx
      .select({
        status: generationItem.status,
        refundedAt: generationItem.refundedAt,
      })
      .from(generationItem)
      .where(eq(generationItem.id, parsedItemId))
      .limit(1);
    if (!existingItem) throw new GenerationItemNotFoundError();
    if (existingItem.status !== "failed") throw new GenerationItemNotFailedError();
    if (existingItem.refundedAt !== null) return "already_refunded";
    throw new GenerationItemNotFailedError();
  }

  const [wallet] = await tx
    .update(creditWallet)
    .set({
      balance: sql`${creditWallet.balance} + ${PRODUCT_RULES.creditCostPerImage}`,
      updatedAt: now,
    })
    .where(eq(creditWallet.userId, item.userId))
    .returning({ balance: creditWallet.balance });
  if (!wallet) throw new CreditAccountNotFoundError();

  await tx.insert(creditTransaction).values({
    userId: item.userId,
    type: "generation_refund",
    amount: PRODUCT_RULES.creditCostPerImage,
    balanceAfter: wallet.balance,
    referenceType: "generation_item",
    referenceId: parsedItemId,
    idempotencyKey,
  });
  await aggregateBatchState(tx, item.batchId);
  return "refunded";
}

export async function adjustUserCredits(
  tx: DbTransaction,
  input: AdjustUserCreditsInput,
): Promise<number> {
  const parsed = adjustUserCreditsSchema.parse(input);
  await requireActiveAdmin(tx, parsed.actorId);
  await lockIdempotencyKey(tx, parsed.idempotencyKey);

  const [existing] = await tx
    .select()
    .from(creditTransaction)
    .where(eq(creditTransaction.idempotencyKey, parsed.idempotencyKey))
    .limit(1);
  if (existing) {
    const [audit] = await tx
      .select({ actorId: adminAuditLog.actorId, reason: adminAuditLog.reason })
      .from(adminAuditLog)
      .where(
        and(
          eq(adminAuditLog.action, "credit.adjust"),
          eq(adminAuditLog.targetType, "user"),
          eq(adminAuditLog.targetId, parsed.userId),
          sql`${adminAuditLog.metadata}->>'idempotencyKey' = ${parsed.idempotencyKey}`,
        ),
      )
      .limit(1);
    if (
      existing.type !== "admin_adjust" ||
      existing.userId !== parsed.userId ||
      existing.amount !== parsed.amount ||
      !audit ||
      audit.actorId !== parsed.actorId ||
      audit.reason !== parsed.reason
    ) {
      throw new CreditIdempotencyConflictError();
    }
    return existing.balanceAfter;
  }

  let balance: number;
  if (parsed.amount < 0) {
    const [wallet] = await tx
      .update(creditWallet)
      .set({
        balance: sql`${creditWallet.balance} + ${parsed.amount}`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(creditWallet.userId, parsed.userId),
          sql`${creditWallet.balance} + ${parsed.amount} >= 0`,
        ),
      )
      .returning({ balance: creditWallet.balance });
    if (!wallet) throw new InsufficientCreditsError();
    balance = wallet.balance;
  } else {
    balance = await incrementWallet(tx, parsed.userId, parsed.amount);
  }

  await tx.insert(creditTransaction).values({
    userId: parsed.userId,
    type: "admin_adjust",
    amount: parsed.amount,
    balanceAfter: balance,
    referenceType: "admin_adjust",
    referenceId: parsed.userId,
    idempotencyKey: parsed.idempotencyKey,
  });

  await tx.insert(adminAuditLog).values({
    actorId: parsed.actorId,
    action: "credit.adjust",
    targetType: "user",
    targetId: parsed.userId,
    reason: parsed.reason,
    metadata: {
      amount: parsed.amount,
      balanceAfter: balance,
      idempotencyKey: parsed.idempotencyKey,
    },
  });

  return balance;
}
