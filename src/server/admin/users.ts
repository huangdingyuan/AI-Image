import { desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { adjustUserCredits, type AdjustUserCreditsInput } from "@/server/credits/service";
import { db } from "@/server/db/client";
import { creditWallet, user } from "@/server/db/schema";
import { requireActiveAdmin } from "./access";
import { AdminServiceError } from "./errors";

const listAdminUsersSchema = z.object({
  query: z.string().trim().max(100).default(""),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(25),
});

export type ListAdminUsersInput = z.input<typeof listAdminUsersSchema>;

function toIso(value: Date | null) {
  return value ? value.toISOString() : null;
}

export async function listAdminUsers(actorId: string, input: ListAdminUsersInput = {}) {
  await requireActiveAdmin(actorId);
  const parsed = listAdminUsersSchema.parse(input);
  const offset = (parsed.page - 1) * parsed.pageSize;
  const search = parsed.query.toLowerCase();
  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      locale: user.locale,
      emailVerified: user.emailVerified,
      disabledAt: user.disabledAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      balance: creditWallet.balance,
    })
    .from(user)
    .leftJoin(creditWallet, eq(creditWallet.userId, user.id))
    .where(
      search
        ? sql`strpos(lower(${user.email}), ${search}) > 0 or strpos(lower(${user.name}), ${search}) > 0`
        : undefined,
    )
    .orderBy(desc(user.createdAt), desc(user.id))
    .limit(parsed.pageSize + 1)
    .offset(offset);

  const hasMore = rows.length > parsed.pageSize;
  const pageRows = hasMore ? rows.slice(0, parsed.pageSize) : rows;
  return {
    users: pageRows.map((row) => ({
      id: row.id,
      name: row.name,
      email: row.email,
      locale: row.locale,
      emailVerified: row.emailVerified,
      disabledAt: toIso(row.disabledAt),
      balance: Number(row.balance ?? 0),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    })),
    page: parsed.page,
    pageSize: parsed.pageSize,
    hasMore,
  };
}

export type AdjustCreditsAsAdminInput = Omit<AdjustUserCreditsInput, "actorId">;

export async function adjustUserCreditsAsAdmin(
  actorId: string,
  input: AdjustCreditsAsAdminInput,
): Promise<number> {
  await requireActiveAdmin(actorId);
  return db.transaction(async (tx) => {
    const [target] = await tx
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, input.userId))
      .limit(1);
    if (!target) {
      throw new AdminServiceError("user_not_found", "user_not_found");
    }
    return adjustUserCredits(tx, { ...input, actorId });
  });
}
