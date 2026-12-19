import { createHash } from "node:crypto";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { SUPPORTED_LOCALES, type SupportedLocale } from "@/config/product";
import { refundGenerationItem } from "@/server/credits/service";
import { db } from "@/server/db/client";
import {
  account,
  creditTransaction,
  creditWallet,
  generationItem,
  outboxEvent,
  session,
  user,
  verification,
  work,
} from "@/server/db/schema";

export const RECENT_AUTH_MAX_AGE_MS = 15 * 60 * 1000;
export const WORK_CLEANUP_EVENT = "work/cleanup";

const nonTerminalStatuses = ["queued", "submitting", "processing", "finalizing"] as const;

const deleteAccountSchema = z.object({
  userId: z.string().trim().min(1),
  confirmationEmail: z.string(),
  sessionCreatedAt: z.date(),
  now: z.date().optional(),
});

export type DeleteAccountInput = z.input<typeof deleteAccountSchema>;
export type AccountServiceErrorCode =
  "CONFIRMATION_MISMATCH" | "RECENT_AUTH_REQUIRED" | "ACCOUNT_UNAVAILABLE";

export class AccountServiceError extends Error {
  constructor(
    readonly code: AccountServiceErrorCode,
    message = code,
  ) {
    super(message);
    this.name = "AccountServiceError";
  }
}

export function isRecentAuthentication(sessionCreatedAt: Date, now: Date = new Date()): boolean {
  return now.getTime() - sessionCreatedAt.getTime() <= RECENT_AUTH_MAX_AGE_MS;
}

export async function updateAccountLocale(input: {
  userId: string;
  locale: SupportedLocale;
}): Promise<{ locale: SupportedLocale }> {
  const locale = z.enum(SUPPORTED_LOCALES).parse(input.locale);
  const [updated] = await db
    .update(user)
    .set({ locale, updatedAt: new Date() })
    .where(and(eq(user.id, input.userId), isNull(user.disabledAt)))
    .returning({ locale: user.locale });
  if (!updated) {
    throw new AccountServiceError("ACCOUNT_UNAVAILABLE");
  }
  return { locale: updated.locale as SupportedLocale };
}

export async function getAccountOverview(userId: string) {
  const [[accountRow], [wallet], ledger] = await Promise.all([
    db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        emailVerified: user.emailVerified,
        locale: user.locale,
        createdAt: user.createdAt,
      })
      .from(user)
      .where(and(eq(user.id, userId), isNull(user.disabledAt)))
      .limit(1),
    db
      .select({ balance: creditWallet.balance })
      .from(creditWallet)
      .where(eq(creditWallet.userId, userId))
      .limit(1),
    db
      .select({
        id: creditTransaction.id,
        type: creditTransaction.type,
        amount: creditTransaction.amount,
        balanceAfter: creditTransaction.balanceAfter,
        createdAt: creditTransaction.createdAt,
      })
      .from(creditTransaction)
      .where(eq(creditTransaction.userId, userId))
      .orderBy(desc(creditTransaction.createdAt), desc(creditTransaction.id))
      .limit(200),
  ]);

  if (!accountRow) {
    throw new AccountServiceError("ACCOUNT_UNAVAILABLE");
  }

  return {
    user: {
      ...accountRow,
      locale: accountRow.locale as SupportedLocale,
      createdAt: accountRow.createdAt.toISOString(),
    },
    credits: wallet?.balance ?? 0,
    ledger: ledger.map((entry) => ({
      ...entry,
      createdAt: entry.createdAt.toISOString(),
    })),
  };
}

function anonymizedEmail(userId: string) {
  const digest = createHash("sha256").update(userId).digest("hex");
  return `deleted+${digest}@deleted.invalid`;
}

export async function deleteAccountForUser(input: DeleteAccountInput) {
  const parsed = deleteAccountSchema.parse(input);
  const now = parsed.now ?? new Date();

  if (!isRecentAuthentication(parsed.sessionCreatedAt, now)) {
    throw new AccountServiceError("RECENT_AUTH_REQUIRED");
  }

  return db.transaction(async (tx) => {
    const [accountRow] = await tx
      .select({
        id: user.id,
        email: user.email,
        disabledAt: user.disabledAt,
      })
      .from(user)
      .where(eq(user.id, parsed.userId))
      .limit(1)
      .for("update");

    if (!accountRow || accountRow.disabledAt !== null) {
      throw new AccountServiceError("ACCOUNT_UNAVAILABLE");
    }
    if (parsed.confirmationEmail !== accountRow.email) {
      throw new AccountServiceError("CONFIRMATION_MISMATCH");
    }

    const activeItems = await tx
      .select({ id: generationItem.id })
      .from(generationItem)
      .where(
        and(
          eq(generationItem.userId, parsed.userId),
          inArray(generationItem.status, [...nonTerminalStatuses]),
        ),
      )
      .for("update");

    if (activeItems.length > 0) {
      await tx
        .update(generationItem)
        .set({
          status: "failed",
          errorCode: "internal_error",
          errorMessage: "Account deleted",
          completedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(generationItem.userId, parsed.userId),
            inArray(generationItem.status, [...nonTerminalStatuses]),
          ),
        );
    }

    const failedUnrefunded = await tx
      .select({ id: generationItem.id })
      .from(generationItem)
      .where(
        and(
          eq(generationItem.userId, parsed.userId),
          eq(generationItem.status, "failed"),
          isNull(generationItem.refundedAt),
        ),
      )
      .for("update");
    for (const item of failedUnrefunded) {
      await refundGenerationItem(tx, item.id);
    }

    await tx
      .update(work)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(work.userId, parsed.userId), isNull(work.deletedAt)));

    await tx.insert(outboxEvent).values({
      eventName: WORK_CLEANUP_EVENT,
      payload: {
        userId: parsed.userId,
        requestedAt: now.toISOString(),
      },
    });

    await tx
      .update(account)
      .set({
        providerId: `deleted:${parsed.userId}`,
        accountId: `deleted:${parsed.userId}`,
        password: null,
        accessToken: null,
        refreshToken: null,
        idToken: null,
        accessTokenExpiresAt: null,
        refreshTokenExpiresAt: null,
        scope: null,
        updatedAt: now,
      })
      .where(eq(account.userId, parsed.userId));

    await tx
      .update(user)
      .set({
        name: "Deleted account",
        email: anonymizedEmail(parsed.userId),
        emailVerified: false,
        image: null,
        role: "user",
        disabledAt: now,
        updatedAt: now,
      })
      .where(eq(user.id, parsed.userId));

    await tx.delete(verification).where(eq(verification.value, parsed.userId));
    await tx.delete(session).where(eq(session.userId, parsed.userId));

    return { deleted: true as const };
  });
}
