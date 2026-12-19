// @vitest-environment node

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auth } from "@/server/auth";
import { grantWelcomeCreditsForVerifiedUser } from "@/server/credits/service";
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

  it("grants welcome credits once through the verified Better Auth flow", async () => {
    const email = `verified-${randomUUID()}@example.com`;
    clearFakeEmailOutbox();

    const signup = await auth.api.signUpEmail({
      body: {
        name: "Grace",
        email,
        password: "correct-horse-battery",
        locale: "en",
      },
    });
    const verificationEmail = getFakeEmailOutbox().find(
      (message) => message.kind === "verification" && message.to === email,
    );
    const verificationUrl = verificationEmail?.text.match(/https?:\/\/\S+/)?.[0];
    expect(verificationUrl).toBeTruthy();
    const token = new URL(verificationUrl!).searchParams.get("token");
    expect(token).toBeTruthy();

    const beforeWallet = await db
      .select()
      .from(creditWallet)
      .where(eq(creditWallet.userId, signup.user.id));
    expect(beforeWallet).toHaveLength(0);

    await auth.api.verifyEmail({ query: { token: token! } });
    await auth.api.verifyEmail({ query: { token: token! } });

    const [verifiedUser] = await db.select().from(user).where(eq(user.id, signup.user.id));
    expect(verifiedUser?.emailVerified).toBe(true);
    expect(verifiedUser?.locale).toBe("en");

    const [wallet] = await db
      .select()
      .from(creditWallet)
      .where(eq(creditWallet.userId, signup.user.id));
    const grants = await db
      .select()
      .from(creditTransaction)
      .where(eq(creditTransaction.userId, signup.user.id));
    expect(wallet?.balance).toBe(30);
    expect(grants).toHaveLength(1);
    expect(grants[0]).toMatchObject({
      type: "welcome_grant",
      amount: 30,
      balanceAfter: 30,
      idempotencyKey: `welcome:${signup.user.id}`,
    });
  });

  it("returns the current wallet balance when recovering welcome credits after spending", async () => {
    const email = `spent-${randomUUID()}@example.com`;
    clearFakeEmailOutbox();

    const signup = await auth.api.signUpEmail({
      body: {
        name: "Lin",
        email,
        password: "correct-horse-battery",
        locale: "en",
      },
    });
    const verificationEmail = getFakeEmailOutbox().find(
      (message) => message.kind === "verification" && message.to === email,
    );
    const verificationUrl = verificationEmail?.text.match(/https?:\/\/\S+/)?.[0];
    const token = verificationUrl ? new URL(verificationUrl).searchParams.get("token") : null;
    expect(token).toBeTruthy();
    await auth.api.verifyEmail({ query: { token: token! } });

    await db
      .update(creditWallet)
      .set({ balance: 27, updatedAt: new Date() })
      .where(eq(creditWallet.userId, signup.user.id));
    await db.insert(creditTransaction).values({
      userId: signup.user.id,
      type: "generation_consume",
      amount: -3,
      balanceAfter: 27,
      referenceType: "generation_batch",
      referenceId: randomUUID(),
      idempotencyKey: `consume:${randomUUID()}`,
    });

    await expect(grantWelcomeCreditsForVerifiedUser(signup.user.id)).resolves.toBe(27);

    const [wallet] = await db
      .select()
      .from(creditWallet)
      .where(eq(creditWallet.userId, signup.user.id));
    const welcomeGrants = await db
      .select()
      .from(creditTransaction)
      .where(eq(creditTransaction.userId, signup.user.id));
    expect(wallet?.balance).toBe(27);
    expect(welcomeGrants.filter((entry) => entry.type === "welcome_grant")).toHaveLength(1);
  });

  it("uses the supplied verification callback when sign-in triggers an unverified email", async () => {
    const email = `unverified-${randomUUID()}@example.com`;
    clearFakeEmailOutbox();
    await auth.api.signUpEmail({
      body: {
        name: "Mina",
        email,
        password: "correct-horse-battery",
        locale: "en",
      },
    });
    clearFakeEmailOutbox();
    const callbackURL =
      "/en/verify-email?status=verified&returnTo=%2Fen%2Fworks%3Fstatus%3Dcompleted";

    await expect(
      auth.api.signInEmail({
        body: {
          email,
          password: "correct-horse-battery",
          callbackURL,
        },
      }),
    ).rejects.toThrow();

    const emailMessage = getFakeEmailOutbox().find(
      (message) => message.kind === "verification" && message.to === email,
    );
    const verificationUrl = emailMessage?.text.match(/https?:\/\/\S+/)?.[0];
    expect(verificationUrl).toBeTruthy();
    expect(new URL(verificationUrl!).searchParams.get("callbackURL")).toBe(callbackURL);
  });
});
