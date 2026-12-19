import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, pool } from "@/server/db/client";
import { user } from "@/server/db/schema";
import type { Database } from "@/server/db/types";

export type PromoteAdminErrorCode =
  "INVALID_EMAIL" | "PRODUCTION_CONFIRMATION_REQUIRED" | "ADMIN_USER_NOT_FOUND";

export class PromoteAdminError extends Error {
  constructor(
    readonly code: PromoteAdminErrorCode,
    message = code,
  ) {
    super(message);
    this.name = "PromoteAdminError";
  }
}

function normalizeEmail(email: string) {
  const parsed = z.string().trim().email().safeParse(email);
  if (!parsed.success) {
    throw new PromoteAdminError("INVALID_EMAIL");
  }
  return parsed.data.toLowerCase();
}

export async function promoteAdmin(input: {
  email: string;
  vercelEnv?: string;
  confirmProd?: boolean;
  database?: Database;
}) {
  if (input.vercelEnv === "production" && input.confirmProd !== true) {
    throw new PromoteAdminError("PRODUCTION_CONFIRMATION_REQUIRED");
  }
  const email = normalizeEmail(input.email);
  const database = input.database ?? db;
  const [updated] = await database
    .update(user)
    .set({ role: "admin", updatedAt: new Date() })
    .where(eq(user.email, email))
    .returning({ id: user.id, email: user.email });
  if (!updated) {
    throw new PromoteAdminError("ADMIN_USER_NOT_FOUND");
  }
  return updated;
}

function parseCliArguments(argv: string[]) {
  const confirmProd = argv.includes("--confirm-prod");
  const positional = argv.filter((argument) => argument !== "--confirm-prod");
  if (positional.length !== 1 || positional[0].startsWith("--")) {
    throw new PromoteAdminError("INVALID_EMAIL");
  }
  return { email: positional[0], confirmProd };
}

const entryPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : null;
if (entryPath === import.meta.url) {
  try {
    const cli = parseCliArguments(process.argv.slice(2));
    const promoted = await promoteAdmin({
      email: cli.email,
      confirmProd: cli.confirmProd,
      vercelEnv: process.env.VERCEL_ENV,
    });
    console.log(`Promoted ${promoted.email} to admin.`);
  } catch (error) {
    const code = error instanceof PromoteAdminError ? error.code : "PROMOTION_FAILED";
    console.error(`Admin promotion failed: ${code}`);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
