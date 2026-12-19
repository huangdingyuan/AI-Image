// @vitest-environment node

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auth } from "@/server/auth";
import { db, pool } from "@/server/db/client";
import { creditTransaction, creditWallet, user } from "@/server/db/schema";
import { clearFakeEmailOutbox, getFakeEmailOutbox } from "@/server/email/client";
import { resetDatabase } from "./helpers";

beforeAll(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await pool.end();
});

describe("Better Auth email signup", () => {
  it("creates a zh-CN user without welcome credits before email verification", async () => {
    const email = `auth-${randomUUID()}@example.com`;
    clearFakeEmailOutbox();

    const result = await auth.api.signUpEmail({
      body: {
        name: "Ada",
        email,
        password: "correct-horse-battery",
      },
    });

    expect(result.user.emailVerified).toBe(false);

    const [createdUser] = await db.select().from(user).where(eq(user.email, email));
    expect(createdUser.locale).toBe("zh-CN");
    expect(createdUser.role).toBe("user");

    const wallets = await db
      .select()
      .from(creditWallet)
      .where(eq(creditWallet.userId, createdUser.id));
    const transactions = await db
      .select()
      .from(creditTransaction)
      .where(eq(creditTransaction.userId, createdUser.id));

    expect(wallets).toHaveLength(0);
    expect(transactions).toHaveLength(0);
    expect(getFakeEmailOutbox()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "verification",
          to: email,
          subject: "验证你的邮箱",
        }),
      ]),
    );
  });
});
