import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { z } from "zod";
import { SUPPORTED_LOCALES } from "@/config/product";
import { db } from "@/server/db/client";
import { account, session, user, verification } from "@/server/db/schema";
import { grantWelcomeCreditsForVerifiedUser } from "@/server/credits/service";
import { sendPasswordResetEmail, sendVerificationEmail } from "@/server/email/client";
import { env } from "@/server/env";

function getUserLocale(user: object) {
  const locale = "locale" in user ? (user as { locale?: unknown }).locale : undefined;
  return typeof locale === "string" ? locale : "zh-CN";
}

export const auth = betterAuth({
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user, session, account, verification },
  }),
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    sendResetPassword: async ({ user: authUser, url }) => {
      await sendPasswordResetEmail({
        to: authUser.email,
        name: authUser.name,
        locale: getUserLocale(authUser),
        url,
      });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user: authUser, url }) => {
      await sendVerificationEmail({
        to: authUser.email,
        name: authUser.name,
        locale: getUserLocale(authUser),
        url,
      });
    },
    afterEmailVerification: async (verifiedUser) => {
      await grantWelcomeCreditsForVerifiedUser(verifiedUser.id);
    },
  },
  advanced: {
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    },
  },
  user: {
    additionalFields: {
      locale: {
        type: "string",
        required: true,
        defaultValue: "zh-CN",
        input: true,
        returned: true,
        validator: {
          input: z.enum(SUPPORTED_LOCALES),
        },
      },
      role: {
        type: "string",
        required: true,
        defaultValue: "user",
        input: false,
        returned: true,
      },
      disabledAt: {
        type: "date",
        required: false,
        defaultValue: null,
        input: false,
        returned: true,
      },
    },
  },
});
