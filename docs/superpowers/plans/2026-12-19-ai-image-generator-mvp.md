# AI 图片生成网站 MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the approved bilingual, Vercel-hosted AI image generation MVP with account verification, 30-image credits, Qwen-Image generation, private works, templates, and an admin console.

**Architecture:** A Next.js App Router application on Vercel uses Neon PostgreSQL through Drizzle, Better Auth for email/password accounts, Upstash for rate limiting, Inngest for durable generation workflows, and private/public Cloudflare R2 buckets for images. Credit deduction, generation records, and outbox events are committed together; provider retries and refunds are idempotent.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind CSS, Drizzle ORM, PostgreSQL, Better Auth, next-intl, Inngest, Qwen-Image, Cloudflare R2, Upstash Redis, Resend, Sentry, Vitest, Testing Library, Playwright, GitHub Actions, Vercel.

**Spec:** `docs/superpowers/specs/2026-12-19-ai-image-generator-design.md`

## Global Constraints

- Deploy to Vercel; use Hobby only for invite-only beta and require Vercel Pro before public commercial launch.
- Use Qwen-Image as the only production image provider; never expose `QWEN_API_KEY` to the browser.
- Grant 30 credits once after email verification; each image costs exactly 1 credit; each batch contains 1–4 images.
- Support `zh-CN` and `en`; all user-facing strings and emails must be localized.
- Use Gallery White colors exactly: `#F7F7F4`, `#FFFFFF`, `#171715`, `#E1E1DB`, `#E4572E`.
- User works are private; template assets are public.
- All credit changes and refunds must be immutable ledger entries protected by unique idempotency keys.
- No payments, image-to-image, public user works, third-party login, or multi-provider routing.
- Never commit real secrets or use the API key pasted into chat; require a newly rotated key in server-only environment variables.
- Use TDD for domain logic and APIs; use Playwright for critical browser flows.
- Keep files focused on one responsibility and commit after every task.

---

### Task 1: Project Foundation and Quality Baseline

**Files:**
- Create: `package.json`, `.gitignore`, `.prettierrc`, `eslint.config.mjs`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`
- Create: `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css`
- Create: `src/config/product.ts`
- Create: `vitest.config.ts`, `tests/setup.ts`, `tests/unit/product-rules.test.ts`
- Create: `docker-compose.test.yml`, `.env.example`

**Interfaces:**
- Consumes: approved design tokens and product limits.
- Produces: `PRODUCT_RULES`, `ALLOWED_ASPECT_RATIOS`, `SUPPORTED_LOCALES`, and the scripts `dev`, `build`, `lint`, `typecheck`, `test`, `test:integration`, and `test:e2e`.

- [ ] **Step 1: Initialize dependencies without replacing the existing repository**

Run:

```powershell
pnpm init
pnpm add next@latest react@latest react-dom@latest better-auth drizzle-orm postgres zod next-intl inngest @upstash/redis @upstash/ratelimit @aws-sdk/client-s3 @aws-sdk/s3-request-presigner resend sharp lucide-react @sentry/nextjs
pnpm add -D typescript @types/node @types/react @types/react-dom tailwindcss @tailwindcss/postcss eslint eslint-config-next vitest @vitest/coverage-v8 @testing-library/react @testing-library/jest-dom jsdom @playwright/test drizzle-kit tsx prettier prettier-plugin-tailwindcss dotenv
```

Create the App Router entry files, `tsconfig.json`, `next-env.d.ts`, `next.config.ts`, `postcss.config.mjs`, and ESLint/Prettier configuration explicitly. Use the `@/*` alias to `src/*`, Tailwind's PostCSS plugin, and strict TypeScript.

Expected: dependency installation and explicit configuration leave `docs/` and `.git/` untouched.

- [ ] **Step 2: Add the failing product-rule test**

Create `tests/unit/product-rules.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  ALLOWED_ASPECT_RATIOS,
  PRODUCT_RULES,
  SUPPORTED_LOCALES,
} from "@/config/product";

describe("product rules", () => {
  it("matches the approved MVP limits", () => {
    expect(PRODUCT_RULES).toEqual({
      welcomeCredits: 30,
      creditCostPerImage: 1,
      maxImagesPerBatch: 4,
      maxPromptLength: 1000,
      maxProviderMinutes: 5,
    });
    expect(ALLOWED_ASPECT_RATIOS).toEqual(["1:1", "3:4", "4:3", "16:9", "9:16"]);
    expect(SUPPORTED_LOCALES).toEqual(["zh-CN", "en"]);
  });
});
```

Update `vitest.config.ts`:

```ts
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    coverage: { reporter: ["text", "html"] },
  },
});
```

Create `tests/setup.ts`:

```ts
import "@testing-library/jest-dom/vitest";
```

- [ ] **Step 3: Run the test and verify it fails**

Run:

```powershell
pnpm test tests/unit/product-rules.test.ts
```

Expected: FAIL because `src/config/product.ts` does not exist.

- [ ] **Step 4: Implement product rules and test infrastructure**

Create `src/config/product.ts`:

```ts
export const SUPPORTED_LOCALES = ["zh-CN", "en"] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export const ALLOWED_ASPECT_RATIOS = ["1:1", "3:4", "4:3", "16:9", "9:16"] as const;
export type AspectRatio = (typeof ALLOWED_ASPECT_RATIOS)[number];

export const PRODUCT_RULES = {
  welcomeCredits: 30,
  creditCostPerImage: 1,
  maxImagesPerBatch: 4,
  maxPromptLength: 1000,
  maxProviderMinutes: 5,
} as const;
```

Create `docker-compose.test.yml`:

```yaml
services:
  postgres:
    image: postgres:17-alpine
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres
      POSTGRES_DB: ai_image_test
    ports:
      - "54329:5432"
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U postgres -d ai_image_test"]
      interval: 2s
      timeout: 2s
      retries: 20
```

Add scripts to `package.json`:

```json
{
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "lint": "eslint .",
    "typecheck": "tsc --noEmit",
    "test": "vitest run tests/unit",
    "test:integration": "vitest run tests/integration",
    "test:e2e": "playwright test",
    "db:generate": "drizzle-kit generate",
    "db:migrate": "drizzle-kit migrate",
    "smoke:qwen": "tsx scripts/qwen-smoke.ts",
    "admin:promote": "tsx scripts/promote-admin.ts"
  }
}
```

Add `.env.example` with the exact variable names from the spec, but no real values. Add `.env*`, `.next/`, `playwright-report/`, `test-results/`, and `.superpowers/` to `.gitignore`.

- [ ] **Step 5: Verify and commit**

Run:

```powershell
pnpm test tests/unit/product-rules.test.ts
pnpm lint
pnpm typecheck
git add .
git commit -m "chore: scaffold next app and quality baseline"
```

Expected: test, lint, and typecheck pass.

---

### Task 2: Environment Validation, Database Schema, and Migrations

**Files:**
- Create: `src/server/env.ts`
- Create: `src/server/db/schema.ts`, `src/server/db/client.ts`, `src/server/db/types.ts`
- Create: `drizzle.config.ts`
- Create: `tests/integration/helpers.ts`, `tests/integration/schema.test.ts`
- Create: `drizzle/0000_initial.sql` through Drizzle generation

**Interfaces:**
- Consumes: `PRODUCT_RULES`, PostgreSQL connection string.
- Produces: `parseEnv`, `env`, `db`, `DbTransaction`, and all Drizzle table exports.

- [ ] **Step 1: Write failing environment and schema tests**

Create `tests/integration/schema.test.ts`:

```ts
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, pool } from "@/server/db/client";
import { resetDatabase } from "./helpers";

beforeAll(async () => {
  await resetDatabase();
});

afterAll(async () => {
  await pool.end();
});

describe("database schema", () => {
  it("contains the MVP domain tables", async () => {
    const result = await db.execute(sql`
      select table_name
      from information_schema.tables
      where table_schema = 'public'
    `);
    const names = result.map((row) => String(row.table_name));
    expect(names).toEqual(
      expect.arrayContaining([
        "user",
        "credit_wallet",
        "credit_transaction",
        "template",
        "generation_batch",
        "generation_item",
        "work",
        "outbox_event",
        "admin_audit_log",
      ]),
    );
  });
});
```

Create `tests/setup-env.ts`:

```ts
process.env.DATABASE_URL ??= "postgres://postgres:postgres@localhost:54329/ai_image_test";
process.env.BETTER_AUTH_SECRET ??= "test-secret-at-least-32-characters-long";
process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
process.env.QWEN_API_KEY ??= "test-qwen-key";
process.env.QWEN_MODEL ??= "qwen-image";
process.env.R2_ACCOUNT_ID ??= "test-account";
process.env.R2_ACCESS_KEY_ID ??= "test-access";
process.env.R2_SECRET_ACCESS_KEY ??= "test-secret";
process.env.R2_PRIVATE_BUCKET ??= "private-test";
process.env.R2_PUBLIC_BUCKET ??= "public-test";
process.env.RESEND_API_KEY ??= "test-resend";
process.env.EMAIL_FROM ??= "noreply@example.com";
process.env.UPSTASH_REDIS_REST_URL ??= "http://localhost:8079";
process.env.UPSTASH_REDIS_REST_TOKEN ??= "test-upstash";
process.env.INNGEST_EVENT_KEY ??= "test-event";
process.env.INNGEST_SIGNING_KEY ??= "test-signing";
```

Update the integration Vitest configuration to load `tests/setup-env.ts`.

- [ ] **Step 2: Start PostgreSQL and verify the test fails**

Run:

```powershell
docker compose -f docker-compose.test.yml up -d
$env:DATABASE_URL="postgres://postgres:postgres@localhost:54329/ai_image_test"
pnpm test:integration tests/integration/schema.test.ts
```

Expected: FAIL because the schema and database client do not exist.

- [ ] **Step 3: Implement environment validation and database client**

Create `src/server/env.ts` with this exported shape:

```ts
import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().url(),
  BETTER_AUTH_SECRET: z.string().min(32),
  BETTER_AUTH_URL: z.string().url(),
  QWEN_API_KEY: z.string().min(1),
  QWEN_MODEL: z.string().min(1).default("qwen-image"),
  R2_ACCOUNT_ID: z.string().min(1),
  R2_ACCESS_KEY_ID: z.string().min(1),
  R2_SECRET_ACCESS_KEY: z.string().min(1),
  R2_PRIVATE_BUCKET: z.string().min(1),
  R2_PUBLIC_BUCKET: z.string().min(1),
  RESEND_API_KEY: z.string().min(1),
  EMAIL_FROM: z.string().email(),
  UPSTASH_REDIS_REST_URL: z.string().url(),
  UPSTASH_REDIS_REST_TOKEN: z.string().min(1),
  INNGEST_EVENT_KEY: z.string().min(1),
  INNGEST_SIGNING_KEY: z.string().min(1),
  SENTRY_DSN: z.string().url().optional(),
  IMAGE_PROVIDER: z.enum(["qwen", "fake"]).default("qwen"),
  STORAGE_DRIVER: z.enum(["r2", "fake"]).default("r2"),
});

export function parseEnv(source: NodeJS.ProcessEnv = process.env) {
  return envSchema.parse(source);
}

export const env = parseEnv();
```

Create `src/server/db/client.ts`:

```ts
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { env } from "@/server/env";
import * as schema from "./schema";

export const pool = postgres(env.DATABASE_URL, { prepare: false });
export const db = drizzle(pool, { schema });
```

- [ ] **Step 4: Implement the domain schema and migration**

Define lowercase snake_case Drizzle tables in `src/server/db/schema.ts`:

- Better Auth-required identity tables: user, session, account, verification.
- `creditWallet`: unique `userId`, non-negative `balance`.
- `creditTransaction`: `type`, `amount`, `balanceAfter`, reference fields, unique `idempotencyKey`.
- `template`: slug, bilingual title/description, prompt prefix, default ratio, cover key, enabled, sort order.
- `generationBatch`: user, prompt, template snapshot JSON, requested count, cost, idempotency key unique per user, status, timestamps.
- `generationItem`: batch, user, provider, model, provider task ID, status, attempts, error fields, object key, refund timestamp.
- `work`: user, item unique, private object key, prompt/template snapshots, MIME, dimensions, size, soft deletion.
- `outboxEvent`: event name, payload JSON, status, attempts, last error, dispatch timestamps.
- `adminAuditLog`: actor, action, target, reason, metadata JSON.

Add indexes for user/task status queries, template enabled/sort queries, and outbox pending queries.

Create `src/server/db/types.ts`:

```ts
import type { db } from "./client";

export type Database = typeof db;
export type DbTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type DbExecutor = Database | DbTransaction;
```

Create `drizzle.config.ts`:

```ts
import "dotenv/config";
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/server/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url: process.env.DATABASE_URL! },
  strict: true,
  verbose: true,
});
```

Run:

```powershell
pnpm db:generate
pnpm db:migrate
```

Create `resetDatabase()` in `tests/integration/helpers.ts` to execute `migrate` and truncate all public tables except migration metadata.

- [ ] **Step 5: Run tests and commit**

Run:

```powershell
pnpm test:integration tests/integration/schema.test.ts
pnpm typecheck
git add package.json pnpm-lock.yaml src/server src tests drizzle drizzle.config.ts .env.example docker-compose.test.yml
git commit -m "feat: add validated database foundation"
```

Expected: schema test and typecheck pass.

---

### Task 3: Authentication, Email Delivery, and Localized App Shell

**Files:**
- Create: `src/server/auth.ts`, `src/server/auth/guards.ts`, `src/server/email/client.ts`, `src/server/email/templates.ts`
- Create: `src/app/api/auth/[...all]/route.ts`
- Create: `src/lib/return-path.ts`
- Create: `src/i18n/routing.ts`, `src/i18n/request.ts`, `src/i18n/navigation.ts`
- Create: `messages/zh-CN.json`, `messages/en.json`, `src/proxy.ts`
- Modify: `next.config.ts`, `src/app/globals.css`
- Delete: `src/app/layout.tsx`, `src/app/page.tsx`
- Create: `src/app/[locale]/layout.tsx`, `src/app/[locale]/page.tsx`
- Create: `tests/unit/return-path.test.ts`, `tests/unit/email-templates.test.ts`, `tests/integration/auth.test.ts`

**Interfaces:**
- Consumes: `db`, environment configuration, Resend.
- Produces: `auth`, `getSession`, `requireUser`, `requireAdmin`, `sendVerificationEmail`, `sendPasswordResetEmail`, `safeReturnPath`, locale routing helpers.

- [ ] **Step 1: Write failing auth helper tests**

Create `tests/unit/return-path.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { safeReturnPath } from "@/lib/return-path";

describe("safeReturnPath", () => {
  it("keeps internal localized paths", () => {
    expect(safeReturnPath("/zh-CN/works?status=completed")).toBe("/zh-CN/works?status=completed");
  });

  it("rejects external and protocol-relative targets", () => {
    expect(safeReturnPath("https://evil.example")).toBe("/zh-CN");
    expect(safeReturnPath("//evil.example")).toBe("/zh-CN");
  });
});
```

Create `tests/unit/email-templates.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { renderVerificationEmail } from "@/server/email/templates";

describe("verification email", () => {
  it("renders localized subject and action URL", () => {
    const mail = renderVerificationEmail({
      locale: "en",
      name: "Ada",
      url: "https://example.com/verify?token=abc",
    });
    expect(mail.subject).toBe("Verify your email");
    expect(mail.html).toContain("https://example.com/verify?token=abc");
    expect(mail.html).toContain("Ada");
  });
});
```

- [ ] **Step 2: Run tests and confirm failure**

Run:

```powershell
pnpm test tests/unit/return-path.test.ts tests/unit/email-templates.test.ts
```

Expected: FAIL because helpers do not exist.

- [ ] **Step 3: Implement authentication and email**

Create `src/server/auth.ts` using `betterAuth`, `drizzleAdapter`, verified email/password login, password reset, and the `locale`, `role`, and `disabledAt` user fields. Configure `sendVerificationEmail` and `sendResetPassword` callbacks to call the Resend adapter only when `EMAIL_DRIVER !== "fake"`; fake mode writes messages to an inspectable in-memory/file outbox used only by tests.

Create `src/server/auth/guards.ts`:

```ts
import { headers } from "next/headers";
import { auth } from "@/server/auth";

export async function getSession() {
  return auth.api.getSession({ headers: await headers() });
}

export async function requireUser() {
  const session = await getSession();
  if (!session?.user || session.user.disabledAt) throw new Error("UNAUTHORIZED");
  return session.user;
}

export async function requireAdmin() {
  const user = await requireUser();
  if (user.role !== "admin") throw new Error("FORBIDDEN");
  return user;
}
```

Expose Better Auth through `src/app/api/auth/[...all]/route.ts`:

```ts
import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/server/auth";

export const { GET, POST } = toNextJsHandler(auth);
```

Implement safe return paths with `new URL(candidate, "http://internal")`, requiring identical origin and only accepting internal localized routes.

- [ ] **Step 4: Configure bilingual routing and Gallery White shell**

Install and configure `next-intl` for `zh-CN` and `en`, with root locale detection and `src/proxy.ts` matching non-API paths. Configure `next.config.ts` with the next-intl plugin.

Replace the temporary Task 1 root layout with `src/app/[locale]/layout.tsx` as the document root layout. Delete the temporary root page so every rendered page passes through locale validation. In `src/app/[locale]/layout.tsx`, set:

- `lang` on `<html>`.
- Page background `#F7F7F4`, text `#171715`.
- Top navigation with localized links for generate, templates, works, and account.
- A compact language selector.
- Auth-aware controls using the server session; do not expose a flash of admin controls.

Add a minimal but functional localized page shell to `/zh-CN` and `/en`; the complete workspace arrives in Task 8.

Create `tests/integration/auth.test.ts` to call `auth.api.signUpEmail` with a unique address and assert the created user has `locale = "zh-CN"` and no welcome credits before verification.

- [ ] **Step 5: Verify and commit**

Run:

```powershell
pnpm test tests/unit/return-path.test.ts tests/unit/email-templates.test.ts
pnpm test:integration tests/integration/auth.test.ts
pnpm typecheck
git add src messages tests next.config.ts
git commit -m "feat: add bilingual auth and email foundation"
```

Expected: auth, template, and routing tests pass.

---

### Task 4: Credit Ledger, Atomic Deduction, Refunds, and Template Domain

**Files:**
- Create: `src/server/credits/service.ts`, `src/server/credits/errors.ts`
- Create: `src/server/templates/service.ts`, `src/server/templates/validation.ts`
- Create: `tests/integration/credits.test.ts`, `tests/integration/templates.test.ts`
- Create: `scripts/seed-templates.ts`

**Interfaces:**
- Consumes: Drizzle transactions and domain tables.
- Produces:
  - `grantWelcomeCredits(tx, userId): Promise<number>`
  - `chargeGeneration(tx, input): Promise<{ batchId: string; itemIds: string[] }>`
  - `refundGenerationItem(tx, itemId): Promise<"refunded" | "already_refunded">`
  - `adjustUserCredits(tx, input): Promise<number>`
  - `listEnabledTemplates()`, `createTemplate(input)`, `updateTemplate(input)`, `setTemplateEnabled(id, enabled)`

- [ ] **Step 1: Write failing ledger and concurrency tests**

Create `tests/integration/credits.test.ts` with these cases:

```ts
it("grants 30 credits exactly once", async () => {
  const userId = await createTestUser();
  await db.transaction((tx) => grantWelcomeCredits(tx, userId));
  await db.transaction((tx) => grantWelcomeCredits(tx, userId));
  expect(await getBalance(userId)).toBe(30);
});

it("does not overspend under concurrent charges", async () => {
  const userId = await createTestUser({ balance: 1 });
  const attempts = await Promise.allSettled([
    db.transaction((tx) => chargeGeneration(tx, baseCharge(userId, "key-a"))),
    db.transaction((tx) => chargeGeneration(tx, baseCharge(userId, "key-b"))),
  ]);
  expect(attempts.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(await getBalance(userId)).toBe(0);
});

it("refunds a failed item once", async () => {
  const { itemIds } = await createChargedBatch({ startingBalance: 30, count: 1 });
  await db.transaction((tx) => refundGenerationItem(tx, itemIds[0]));
  await db.transaction((tx) => refundGenerationItem(tx, itemIds[0]));
  expect(await getBalanceForItem(itemIds[0])).toBe(30);
});
```

Create `tests/integration/templates.test.ts` covering create, bilingual fields, disable, and sort ordering.

- [ ] **Step 2: Run tests and verify failure**

Run:

```powershell
pnpm test:integration tests/integration/credits.test.ts tests/integration/templates.test.ts
```

Expected: FAIL because services do not exist.

- [ ] **Step 3: Implement transactional credit service**

In `src/server/credits/service.ts`, use one conditional SQL update for deduction:

```ts
const [wallet] = await tx
  .update(creditWallet)
  .set({ balance: sql`${creditWallet.balance} - ${cost}`, updatedAt: new Date() })
  .where(and(eq(creditWallet.userId, userId), gte(creditWallet.balance, cost)))
  .returning({ balance: creditWallet.balance });
if (!wallet) throw new InsufficientCreditsError();
```

Use unique idempotency keys:

- Welcome: `welcome:${userId}`
- Consume: `consume:${batchId}`
- Refund: `refund:${itemId}`
- Admin adjustment: caller-supplied UUID

On duplicate idempotency key, return the existing outcome without changing the balance. Refund a failed item only when `refundedAt` is null, and update `refundedAt`, wallet, ledger, and batch state in the same transaction.

Implement `adjustUserCredits` so negative adjustments fail when `balance + delta < 0`; always insert `admin_audit_log`.

- [ ] **Step 4: Implement template domain and seed script**

Validate bilingual title/description, slug, prompt prefix, allowed ratio, sort order, and enabled state with Zod. Template CRUD requires an actor admin ID and writes an audit entry for mutations.

Create `scripts/seed-templates.ts` with five deterministic templates:

- `cinematic-portrait`
- `product-ad`
- `architecture-concept`
- `minimal-poster`
- `film-scene`

The script reads fixture cover keys from environment-independent constants and is idempotent by slug.

- [ ] **Step 5: Verify and commit**

Run:

```powershell
pnpm test:integration tests/integration/credits.test.ts tests/integration/templates.test.ts
pnpm typecheck
git add src/server/credits src/server/templates scripts tests/integration
git commit -m "feat: add atomic credits and template domain"
```

Expected: all ledger, concurrency, refund, and template tests pass.

---

### Task 5: Qwen-Image Provider and R2 Storage Boundaries

**Files:**
- Create: `src/server/providers/types.ts`, `src/server/providers/factory.ts`
- Create: `src/server/providers/qwen-image.ts`, `src/server/providers/fake.ts`
- Create: `src/server/storage/types.ts`, `src/server/storage/r2.ts`, `src/server/storage/fake.ts`, `src/server/storage/image-validation.ts`
- Create: `scripts/qwen-smoke.ts`
- Create: `tests/unit/qwen-provider.test.ts`, `tests/unit/image-validation.test.ts`
- Create: `tests/fixtures/qwen-submit.json`, `tests/fixtures/qwen-success.json`

**Interfaces:**
- Consumes: `env`, `fetch`, AWS SDK, Sharp.
- Produces:
  - `ImageProvider.submit(input: ProviderImageInput): Promise<{ taskId: string }>`
  - `ImageProvider.getStatus(taskId: string): Promise<ProviderTaskStatus>`
  - `ObjectStorage.putPrivate`, `putPublic`, `getSignedUrl`, `delete`, `getObject`
  - `validateGeneratedImage(buffer: Buffer, declaredType: string | null)`

- [ ] **Step 1: Write failing provider and file validation tests**

Create `tests/unit/qwen-provider.test.ts`:

```ts
it("maps a completed Qwen response to a provider-neutral result", async () => {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(JSON.stringify({ output: { task_status: "SUCCEEDED", results: [{ url: "https://result.example/image.png" }] } }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
  const provider = createQwenProvider({ apiKey: "secret", model: "qwen-image", fetchImpl: fetchMock });
  await expect(provider.getStatus("task-1")).resolves.toEqual({
    state: "succeeded",
    imageUrl: "https://result.example/image.png",
  });
});
```

Create `tests/unit/image-validation.test.ts` using a real 1×1 PNG buffer. Assert that valid PNG passes, text fails, and buffers over 20 MB fail.

- [ ] **Step 2: Run tests and confirm failure**

Run:

```powershell
pnpm test tests/unit/qwen-provider.test.ts tests/unit/image-validation.test.ts
```

Expected: FAIL because provider and validation modules do not exist.

- [ ] **Step 3: Implement provider contract and Qwen adapter**

Define:

```ts
export type ProviderImageInput = {
  prompt: string;
  aspectRatio: "1:1" | "3:4" | "4:3" | "16:9" | "9:16";
};

export type ProviderTaskStatus =
  | { state: "queued" }
  | { state: "processing" }
  | { state: "succeeded"; imageUrl: string }
  | { state: "failed"; code: string; message: string; retryable: boolean };
```

The Qwen adapter sends the API key only in server-side authorization headers, applies a 20-second submit/status timeout, maps provider responses to the neutral contract, classifies 429/5xx/network failures as retryable, and never returns raw provider messages to the browser.

Create `scripts/qwen-smoke.ts` that loads environment variables, submits one small 1:1 image using the real Qwen adapter, polls until terminal state for at most five minutes, downloads and validates the image, and prints only task state and byte size.

- [ ] **Step 4: Implement R2 and fake storage drivers**

Use `S3Client` with Cloudflare R2 endpoint:

```ts
const endpoint = `https://${accountId}.r2.cloudflarestorage.com`;
```

Implement:

- Private upload with server-selected key, MIME, and length.
- Public template upload.
- 60-second signed GET URL.
- Object stream response.
- Object deletion.
- Fake driver using `.tmp/fake-storage/` for E2E and local tests.

Image validation uses Sharp metadata plus magic-byte checks, permits only PNG/JPEG/WebP, enforces at most 20 MB and dimensions between 64 and 8192 pixels.

- [ ] **Step 5: Verify and commit**

Run:

```powershell
pnpm test tests/unit/qwen-provider.test.ts tests/unit/image-validation.test.ts
pnpm typecheck
git add src/server/providers src/server/storage scripts/qwen-smoke.ts tests
git commit -m "feat: add qwen provider and object storage boundaries"
```

Expected: provider contract and file validation tests pass without calling paid APIs.

---

### Task 6: Generation Submission, Outbox, Status API, and Rate Limiting

**Files:**
- Create: `src/server/generation/validation.ts`, `src/server/generation/service.ts`, `src/server/generation/queries.ts`
- Create: `src/server/rate-limit.ts`, `src/server/outbox/service.ts`
- Create: `src/app/api/generations/route.ts`, `src/app/api/generations/[batchId]/route.ts`
- Create: `tests/integration/generation-submit.test.ts`, `tests/integration/rate-limit.test.ts`

**Interfaces:**
- Consumes: `requireUser`, `chargeGeneration`, `db`, Upstash, Inngest event sender.
- Produces:
  - `POST /api/generations`
  - `GET /api/generations/:batchId`
  - `createGenerationRequest(input)`
  - `dispatchPendingOutbox(limit)`
  - `enforceRateLimit(kind, identifier)`

- [ ] **Step 1: Write failing submission tests**

Create `tests/integration/generation-submit.test.ts`:

```ts
it("charges once and returns the same batch for a duplicate idempotency key", async () => {
  const userId = await createVerifiedUser({ balance: 30 });
  const input = {
    userId,
    prompt: "雨后的上海街头，电影感",
    aspectRatio: "16:9",
    count: 2,
    idempotencyKey: "41111111-1111-4111-8111-111111111111",
  };
  const first = await createGenerationRequest(input);
  const second = await createGenerationRequest(input);
  expect(second.batchId).toBe(first.batchId);
  expect(await getBalance(userId)).toBe(28);
  expect(await countGenerationItems(first.batchId)).toBe(2);
  expect(await countOutboxEvents(first.batchId)).toBe(2);
});
```

Also test invalid prompt length, count 0/5, unsupported ratio, unverified user, and insufficient credits.

- [ ] **Step 2: Run tests and confirm failure**

Run:

```powershell
pnpm test:integration tests/integration/generation-submit.test.ts
```

Expected: FAIL because generation service and outbox do not exist.

- [ ] **Step 3: Implement validated generation submission and outbox**

Use Zod to enforce the exact prompt, ratio, count, and UUID idempotency rules. `createGenerationRequest` must:

1. Check verified, enabled user.
2. Check at most two unfinished batches for the user.
3. Start a transaction.
4. Call `chargeGeneration`.
5. Insert one `outbox_event` per item with event name `generation/item.requested`.
6. Return `{ batchId, itemIds }`.

After commit, call `dispatchPendingOutbox`. Sending uses Inngest event ID `outbox:${event.id}`. A confirmed delivery updates the outbox row; a failure leaves it pending and returns `202` because reconciliation will retry it.

Create `GET /api/generations/[batchId]` to return batch status, item statuses, error codes, and work IDs only after ownership verification. It also dispatches pending outbox events for that user with a maximum of four events per request.

- [ ] **Step 4: Implement Upstash rate limiting**

Create named limiters matching the spec defaults:

```ts
export const limiters = {
  register: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(5, "1h") }),
  login: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(10, "10m") }),
  forgotPassword: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(3, "1h") }),
  generateUser: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(20, "1h") }),
  generateIp: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(40, "1h") }),
  statusUser: new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(120, "1m") }),
};
```

Return `429` with `Retry-After` and standard error code `rate_limited`. In tests, inject an in-memory limiter.

- [ ] **Step 5: Verify and commit**

Run:

```powershell
pnpm test:integration tests/integration/generation-submit.test.ts tests/integration/rate-limit.test.ts
pnpm typecheck
git add src/server/generation src/server/outbox src/server/rate-limit.ts src/app/api/generations tests/integration
git commit -m "feat: add idempotent generation submission api"
```

Expected: duplicate requests charge once, invalid input is rejected, and rate limits pass.

---

### Task 7: Durable Inngest Generation Worker and Recovery

**Files:**
- Create: `src/server/generation/processor.ts`, `src/server/generation/status.ts`
- Create: `src/server/inngest/client.ts`, `src/server/inngest/functions.ts`
- Create: `src/app/api/inngest/route.ts`
- Create: `tests/unit/generation-processor.test.ts`
- Create: `tests/integration/generation-worker.test.ts`

**Interfaces:**
- Consumes: provider, storage, credits, outbox, database.
- Produces:
  - `processGenerationItem(deps, itemId): Promise<"succeeded" | "failed">`
  - `recomputeBatchState(batchId)`
  - `reconcileGenerationWork()`
  - Inngest function `processGenerationItemFn`

- [ ] **Step 1: Write failing worker tests**

Create unit tests with injected fake provider/storage:

```ts
it("stores a successful image and completes the item", async () => {
  const deps = createFakeWorkerDeps({
    statuses: [
      { state: "processing" },
      { state: "succeeded", imageUrl: "https://images.example/result.png" },
    ],
  });
  await expect(processGenerationItem(deps, "item-1")).resolves.toBe("succeeded");
  expect(deps.storage.putPrivate).toHaveBeenCalledOnce();
  expect(deps.credits.refundGenerationItem).not.toHaveBeenCalled();
});

it("refunds exactly once after a permanent provider rejection", async () => {
  const deps = createFakeWorkerDeps({
    submitError: new ProviderRejectedError("provider_rejected"),
  });
  await expect(processGenerationItem(deps, "item-1")).resolves.toBe("failed");
  await expect(processGenerationItem(deps, "item-1")).resolves.toBe("failed");
  expect(deps.credits.refundGenerationItem).toHaveBeenCalledTimes(2);
  expect(deps.creditServiceRecordedRefunds).toBe(1);
});
```

- [ ] **Step 2: Run tests and verify failure**

Run:

```powershell
pnpm test tests/unit/generation-processor.test.ts
```

Expected: FAIL because worker modules do not exist.

- [ ] **Step 3: Implement provider-independent item processing**

`processGenerationItem` must:

1. Claim only `queued` or retryable `processing` items with a conditional status update.
2. Submit to the provider when no task ID exists.
3. Poll with provider state; return retryable failures to Inngest.
4. Download the image with a 20-second timeout and `Content-Length <= 20 MB`.
5. Validate with `validateGeneratedImage`.
6. Upload to the private bucket under `works/{userId}/{itemId}.{ext}`.
7. In one transaction create the work, mark the item succeeded, and recompute batch state.
8. On non-retryable error or five-minute deadline, mark failed and call `refundGenerationItem`.

Use an idempotent upload key so retries overwrite the same object rather than create duplicates.

- [ ] **Step 4: Wire Inngest and reconciliation**

Configure Inngest:

```ts
export const processGenerationItemFn = inngest.createFunction(
  {
    id: "process-generation-item",
    retries: 3,
    idempotency: "event.data.outboxId",
    cancelOn: [{ event: "generation/item.cancel", match: "data.itemId" }],
  },
  { event: "generation/item.requested" },
  async ({ event, step }) => processWithInngestSteps(event.data, step),
);
```

Expose GET/POST/PUT through `serve({ client: inngest, functions: [processGenerationItemFn] })`.

Implement `reconcileGenerationWork` to:

- Dispatch pending outbox rows in age order.
- Mark processing items older than five minutes failed and refund them.
- Recompute any non-terminal batches whose items are all terminal.
- Return counts for pending, timed out, and completed.

- [ ] **Step 5: Verify and commit**

Run:

```powershell
pnpm test tests/unit/generation-processor.test.ts
pnpm test:integration tests/integration/generation-worker.test.ts
pnpm typecheck
git add src/server/generation src/server/inngest src/app/api/inngest tests
git commit -m "feat: add durable generation worker and recovery"
```

Expected: success, permanent failure, retryable failure, timeout, partial batch, and reconciliation tests pass.

---

### Task 8: Gallery White Workspace and Live Generation UI

**Files:**
- Create: `src/features/generation/schema.ts`, `src/features/generation/use-generation-polling.ts`
- Create: `src/features/templates/template-strip.tsx`
- Create: `src/features/works/generation-result-card.tsx`
- Create: `src/components/workspace/prompt-panel.tsx`, `src/components/workspace/workspace-shell.tsx`
- Modify: `src/app/[locale]/page.tsx`, `src/app/globals.css`
- Create: `tests/unit/use-generation-polling.test.tsx`, `tests/unit/prompt-panel.test.tsx`

**Interfaces:**
- Consumes: `/api/generations`, `/api/generations/:batchId`, enabled templates, session.
- Produces: the approved desktop 28/72 workbench, template strip, mobile stacked flow, and polling hook.

- [ ] **Step 1: Write failing UI behavior tests**

Create `tests/unit/use-generation-polling.test.tsx` with fake timers:

```tsx
it("polls every two seconds, slows to five seconds, and stops at completion", async () => {
  const responses = [
    { status: "processing", items: [] },
    { status: "processing", items: [] },
    { status: "completed", items: [] },
  ];
  renderHook(() => useGenerationPolling("batch-1", { fetchBatch: vi.fn().mockImplementation(() => Promise.resolve(responses.shift())) }));
  await vi.advanceTimersByTimeAsync(2000);
  await vi.advanceTimersByTimeAsync(5000);
  await vi.advanceTimersByTimeAsync(5000);
  expect(fetchBatch).toHaveBeenCalledTimes(3);
});
```

Create `tests/unit/prompt-panel.test.tsx`:

```tsx
it("disables generation for an empty prompt and shows remaining credits", () => {
  render(<PromptPanel credits={27} isAuthenticated onSubmit={vi.fn()} />);
  expect(screen.getByText("剩余 27 张")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /生成图片/ })).toBeDisabled();
});
```

- [ ] **Step 2: Run tests and verify failure**

Run:

```powershell
pnpm test tests/unit/use-generation-polling.test.tsx tests/unit/prompt-panel.test.tsx
```

Expected: FAIL because components and hook do not exist.

- [ ] **Step 3: Implement workspace components**

Use the exact Gallery White tokens from `globals.css`. Implement:

- Desktop `grid-cols-[28%_1fr]` with left prompt panel and right recent results.
- A fixed-height bottom template strip on desktop.
- Mobile order: prompt, credits/status, current jobs, recent works.
- Prompt character counter, style template selection, five ratio buttons, 1–4 count control, and generate button with lucide icons.
- Unauthenticated submit saves the draft in `sessionStorage`, routes to localized login, and restores it afterward.
- Result cards use actual image URLs; error cards show localized standard error and retry action.
- No marketing hero, decorative gradient, orb, or card nesting.

Create a client-side idempotency UUID before submission and reuse it for network retries of the same logical request.

- [ ] **Step 4: Implement polling and submission state**

`useGenerationPolling` polls at 2 seconds for the first 30 seconds, 5 seconds afterward, pauses when `document.hidden`, and stops on `completed`, `partially_failed`, or `failed`. It cancels timers on unmount.

When submission succeeds, prepend the batch to the current session list. On page reload, load active batches from the works endpoint and resume polling.

- [ ] **Step 5: Verify and commit**

Run:

```powershell
pnpm test tests/unit/use-generation-polling.test.tsx tests/unit/prompt-panel.test.tsx
pnpm typecheck
git add src/features src/components/workspace src/app tests/unit
git commit -m "feat: build gallery white generation workspace"
```

Expected: UI behavior tests pass and the first screen is usable at desktop and mobile widths.

---

### Task 9: Works, Account, Authentication Pages, Templates, and Legal Pages

**Files:**
- Create: `src/app/api/works/route.ts`, `src/app/api/works/[workId]/route.ts`, `src/app/api/works/[workId]/download/route.ts`, `src/app/api/works/[workId]/image/route.ts`
- Create: `src/server/works/service.ts`, `src/server/account/service.ts`
- Create: `src/app/[locale]/works/page.tsx`, `src/app/[locale]/templates/page.tsx`, `src/app/[locale]/account/page.tsx`
- Create: `src/app/[locale]/login/page.tsx`, `register/page.tsx`, `verify-email/page.tsx`, `forgot-password/page.tsx`, `reset-password/page.tsx`
- Create: `src/app/[locale]/privacy/page.tsx`, `terms/page.tsx`
- Create: `src/components/auth/*`, `src/components/works/*`, `src/components/templates/*`
- Create: `tests/integration/works-access.test.ts`, `tests/unit/works-list.test.tsx`

**Interfaces:**
- Consumes: session guards, storage driver, credits/templates services.
- Produces: private work list/delete/download, account deletion, full auth pages, public template gallery, legal pages.

- [ ] **Step 1: Write failing ownership and UI tests**

Create `tests/integration/works-access.test.ts`:

```ts
it("prevents a user from reading another user's work", async () => {
  const owner = await createVerifiedUser();
  const other = await createVerifiedUser();
  const work = await createStoredWork(owner);
  await expect(getWorkForUser(other, work.id)).rejects.toThrow("FORBIDDEN");
});
```

Create `tests/unit/works-list.test.tsx` asserting that download and delete controls render, retry appears only for failed items, and delete requires confirmation.

- [ ] **Step 2: Run tests and verify failure**

Run:

```powershell
pnpm test tests/unit/works-list.test.tsx
pnpm test:integration tests/integration/works-access.test.ts
```

Expected: FAIL because work services and components do not exist.

- [ ] **Step 3: Implement private work and account APIs**

Work endpoints:

- `GET /api/works`: cursor pagination, optional status filter, owner only.
- `DELETE /api/works/:workId`: sets `deletedAt`, writes audit-free user action.
- `GET /api/works/:workId/image`: verifies ownership and streams private R2 object with private cache headers.
- `GET /api/works/:workId/download`: verifies ownership and returns a 302 to a 60-second signed URL.

Account deletion:

1. Verify a recent session and require typed email confirmation.
2. Cancel non-terminal items and refund credits.
3. Delete/soft-delete works and enqueue cleanup.
4. Disable and anonymize Better Auth identity fields.
5. Delete active sessions.

- [ ] **Step 4: Implement pages and forms**

Build functional localized pages with loading, empty, error, and success states:

- Login supports safe `returnTo` and preserved generation draft.
- Register submits email/password and shows “check your inbox”.
- Verification page reports success once and refreshes credits.
- Forgot/reset password forms show actionable validation errors.
- Template gallery displays enabled templates and a “use template” action returning to the homepage with template query parameter.
- Works page shows batch status, partial failure, refund notification, protected previews, download, retry link, and confirmed delete.
- Account page shows credit balance, immutable ledger, locale preference, and account deletion.
- Privacy and Terms pages contain complete bilingual product terms; do not use lorem ipsum.

Use semantic forms, visible focus outlines, 44px minimum touch targets, labels for all inputs, and localized validation.

- [ ] **Step 5: Verify and commit**

Run:

```powershell
pnpm test tests/unit/works-list.test.tsx
pnpm test:integration tests/integration/works-access.test.ts
pnpm typecheck
git add src/app src/components src/server src/features tests
git commit -m "feat: add private works account and localized pages"
```

Expected: ownership tests pass and all primary routes return complete localized pages.

---

### Task 10: Admin Console, Template Management, and Audit Trail

**Files:**
- Create: `src/server/admin/users.ts`, `src/server/admin/tasks.ts`, `src/server/admin/templates.ts`
- Create: `src/app/api/admin/users/route.ts`, `src/app/api/admin/users/[userId]/credits/route.ts`
- Create: `src/app/api/admin/templates/route.ts`, `src/app/api/admin/templates/[templateId]/route.ts`
- Create: `src/app/api/admin/tasks/route.ts`
- Create: `src/app/[locale]/admin/page.tsx`, `src/components/admin/*`
- Create: `scripts/promote-admin.ts`
- Create: `tests/integration/admin.test.ts`

**Interfaces:**
- Consumes: `requireAdmin`, `adjustUserCredits`, template services, audit log.
- Produces: admin-only user, credit, template, and task APIs plus `/admin`.

- [ ] **Step 1: Write failing admin authorization tests**

Create `tests/integration/admin.test.ts`:

```ts
it("rejects a normal user from adjusting credits", async () => {
  const actor = await createVerifiedUser({ role: "user" });
  await expect(
    adjustUserCreditsAsAdmin(actor.id, {
      userId: "target-user",
      amount: 10,
      reason: "beta support",
      idempotencyKey: "6e2c7335-ad03-4bd7-8c4c-b3db7a3fa352",
    }),
  ).rejects.toThrow("FORBIDDEN");
});

it("records actor, reason, and balance after an admin adjustment", async () => {
  const admin = await createVerifiedUser({ role: "admin" });
  const target = await createVerifiedUser({ balance: 5 });
  await adjustUserCreditsAsAdmin(admin.id, {
    userId: target.id,
    amount: 10,
    reason: "beta support",
    idempotencyKey: "69d522c3-1a11-4dc0-b2b7-f15573a5aa09",
  });
  expect(await getBalance(target.id)).toBe(15);
  expect(await latestAuditReason()).toBe("beta support");
});
```

- [ ] **Step 2: Run tests and confirm failure**

Run:

```powershell
pnpm test:integration tests/integration/admin.test.ts
```

Expected: FAIL because admin services do not exist.

- [ ] **Step 3: Implement admin services and APIs**

Every admin service receives `actorId`, reloads the actor from the database, and requires `role === "admin"` and `disabledAt === null`. Do not trust role values from client cookies directly.

User search returns email, locale, verification, disabled state, numeric balance, and timestamps. Credit adjustment requires `reason.length >= 3`, signed integer amount within `-1000..1000`, and UUID idempotency key.

Template image upload accepts only PNG/JPEG/WebP up to 10 MB, validates with Sharp, writes the public R2 bucket, and rolls back the template row if upload fails.

Task view shows batch/user IDs, prompt length only, standard error code, retries, timestamps, and refund status; it does not expose provider secrets or raw exceptions.

- [ ] **Step 4: Build admin UI and bootstrap script**

`/admin` uses tabs for Users, Templates, and Tasks. It includes:

- Search field and paginated table.
- Credit adjustment dialog with required reason.
- Template create/edit form with bilingual fields, ratio select, sort order, enabled toggle, and image preview.
- Read-only task table with status filters.
- Clear success and error banners.

`scripts/promote-admin.ts` reads one email argument and updates that user's role; it refuses to run without an explicit `--confirm-prod` flag when `VERCEL_ENV=production`.

- [ ] **Step 5: Verify and commit**

Run:

```powershell
pnpm test:integration tests/integration/admin.test.ts
pnpm typecheck
git add src/server/admin src/app/api/admin src/app/[locale]/admin src/components/admin scripts/promote-admin.ts tests
git commit -m "feat: add secure admin console and audit trail"
```

Expected: admin authorization, adjustment, and audit tests pass.

---

### Task 11: Scheduled Recovery, Backups, Health, and Observability

**Files:**
- Create: `src/app/api/cron/daily/route.ts`, `src/app/api/health/route.ts`
- Create: `src/server/operations/backup.ts`, `src/server/operations/cleanup.ts`, `src/server/operations/reconcile.ts`
- Create: `scripts/restore-backup.ts`
- Create: `src/instrumentation.ts`, `sentry.client.config.ts`, `sentry.server.config.ts`, `sentry.edge.config.ts`
- Create: `tests/unit/cron-auth.test.ts`, `tests/integration/daily-maintenance.test.ts`
- Create: `vercel.json`

**Interfaces:**
- Consumes: `CRON_SECRET`, database, storage, reconciliation functions.
- Produces: authorized daily maintenance, health check, Sentry initialization, and scheduled cleanup/backup/recovery.

- [ ] **Step 1: Write failing cron and cleanup tests**

Create `tests/unit/cron-auth.test.ts` verifying missing/wrong bearer tokens return `401`.

Create `tests/integration/daily-maintenance.test.ts`:

```ts
it("times out stale processing items, refunds once, and removes expired soft-deleted work", async () => {
  const stale = await createStaleProcessingItem({ ageMinutes: 6 });
  const deleted = await createSoftDeletedWork({ deletedMinutesAgo: 8 * 24 * 60 });
  const result = await runDailyMaintenance();
  expect(result.timedOutItems).toBe(1);
  expect(await itemHasSingleRefund(stale.itemId)).toBe(true);
  expect(await fakeStorage.exists(deleted.objectKey)).toBe(false);
});
```

- [ ] **Step 2: Run tests and confirm failure**

Run:

```powershell
pnpm test tests/unit/cron-auth.test.ts
pnpm test:integration tests/integration/daily-maintenance.test.ts
```

Expected: FAIL because maintenance modules do not exist.

- [ ] **Step 3: Implement daily maintenance and health**

`/api/cron/daily` requires `Authorization: Bearer <CRON_SECRET>`. It runs in this order:

1. Reconcile pending outbox events and stale items.
2. Clean up soft-deleted works older than seven days and orphaned temporary objects.
3. Stream all application tables in primary-key order as versioned NDJSON, gzip it, and upload it to `backups/YYYY-MM-DD.ndjson.gz` in the private bucket. The backup includes a schema/migration version header so restore can reject incompatible files.
4. Delete backups older than seven days.
5. Return structured counts without database URLs or bucket credentials.

`scripts/restore-backup.ts` downloads and verifies one backup into an explicitly named empty Neon branch/database, restores table data inside a transaction, and prints row counts. It refuses to run against `production` unless passed both `--confirm-restore` and the exact backup filename.

`/api/health` checks application startup and `select 1`; it returns 200 with `{ status: "ok" }` or 503 with no internal details.

Add `vercel.json`:

```json
{
  "regions": ["sin1"],
  "crons": [{ "path": "/api/cron/daily", "schedule": "0 3 * * *" }]
}
```

- [ ] **Step 4: Configure Sentry redaction**

Initialize Sentry only when `SENTRY_DSN` exists. Set `sendDefaultPii` false and add `beforeSend`/`beforeBreadcrumb` redaction for `authorization`, `cookie`, `token`, `apiKey`, email, and prompt fields. Capture server errors from API handlers and Inngest functions without transmitting request bodies.

- [ ] **Step 5: Verify and commit**

Run:

```powershell
pnpm test tests/unit/cron-auth.test.ts
pnpm test:integration tests/integration/daily-maintenance.test.ts
pnpm typecheck
git add src/app/api/cron src/app/api/health src/server/operations src/instrumentation.ts sentry.*.config.ts vercel.json tests
git commit -m "feat: add scheduled recovery backup and monitoring"
```

Expected: authorization, timeout refund, cleanup, and health tests pass.

---

### Task 12: End-to-End Coverage, CI, Deployment Configuration, and Runbook

**Files:**
- Create: `playwright.config.ts`, `.github/workflows/ci.yml`
- Create: `tests/e2e/auth-generation.spec.ts`, `tests/e2e/admin.spec.ts`, `tests/e2e/mobile.spec.ts`
- Create: `src/app/api/test/emails/route.ts` guarded by `E2E=true`
- Create: `README.md`, `docs/deployment.md`, `docs/operations.md`
- Modify: `.env.example`, `package.json`, `docker-compose.test.yml`

**Interfaces:**
- Consumes: completed application and fake provider/storage/email drivers.
- Produces: automated CI, critical browser coverage, and a repeatable Vercel deployment/runbook.

- [ ] **Step 1: Write failing critical-flow E2E tests**

Create `tests/e2e/auth-generation.spec.ts`:

```ts
test("register, verify, generate, and download", async ({ page, request }) => {
  await page.goto("/en/register");
  await page.getByLabel("Email").fill("ada@example.com");
  await page.getByLabel("Password").fill("Correct-Horse-42!");
  await page.getByRole("button", { name: "Create account" }).click();
  const verificationUrl = await getLatestEmailAction(request, "ada@example.com");
  await page.goto(verificationUrl);
  await expect(page.getByText("30 images remaining")).toBeVisible();
  await page.goto("/en");
  await page.getByLabel("Describe your image").fill("editorial portrait in rain");
  await page.getByRole("button", { name: "Generate image" }).click();
  await expect(page.getByText("Completed")).toBeVisible({ timeout: 30000 });
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download" }).first().click();
  await download;
});
```

Add partial-failure refund, cross-user access denial, admin adjustment/template management, and mobile stacked-layout tests.

- [ ] **Step 2: Run E2E and verify failure**

Run:

```powershell
docker compose -f docker-compose.test.yml up -d postgres
pnpm exec playwright install chromium
pnpm test:e2e
```

Expected: FAIL until the fake-test route, provider/storage fixtures, and web servers are configured.

- [ ] **Step 3: Configure deterministic E2E infrastructure**

Use `IMAGE_PROVIDER=fake`, `STORAGE_DRIVER=fake`, `EMAIL_DRIVER=fake`, and `E2E=true`. The fake provider returns a fixture image after one processing poll; a test-only provider mode returns partial failure for prompts beginning with `FAIL_ONE`.

Playwright `webServer` starts:

- Next.js on port 3100 with the test environment.
- Inngest dev server pointed at `http://localhost:3100/api/inngest`.

The test email route is available only when `E2E=true` and `NODE_ENV !== "production"`; it returns the latest verification/reset action URL for a test address.

- [ ] **Step 4: Add GitHub Actions and deployment documentation**

`.github/workflows/ci.yml`:

- Installs pnpm and Node 24.
- Starts PostgreSQL 17 service on port 5432.
- Runs `pnpm install --frozen-lockfile`.
- Runs the Drizzle migration generation check with `pnpm db:generate` and asserts that the working tree has no migration diff.
- Runs lint, typecheck, unit tests, integration tests, build, and Playwright with installed Chromium.
- Uploads Playwright report on failure.

`docs/deployment.md` documents exact Vercel/Neon/R2/Upstash/Inngest/Resend/Sentry setup, environment variables, preview/production separation, migration order, custom domain, Vercel Pro upgrade, and post-deploy smoke tests. `docs/operations.md` documents backup restore with `scripts/restore-backup.ts`, stale jobs, refund checks, admin promotion, and incident rollback.

`README.md` contains local setup, Docker PostgreSQL, test commands, architecture summary, and links to the spec and runbooks.

- [ ] **Step 5: Run full verification and commit**

Run:

```powershell
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm build
pnpm test:e2e
git add .github playwright.config.ts tests/e2e src/app/api/test README.md docs package.json pnpm-lock.yaml .env.example docker-compose.test.yml
git commit -m "test: add e2e coverage ci and deployment runbook"
```

Expected: every automated check passes. Real Qwen and Vercel deployment remain manual because they require rotated credentials and account access.

---

## Spec Coverage Review

- Visual design, first-screen layout, responsive behavior: Tasks 3 and 8.
- Bilingual routes, emails, terms, privacy: Tasks 3, 9, and 12.
- Better Auth validation, verification, password reset, safe redirects: Task 3.
- 30-credit grant, atomic deduction, idempotent refund, admin adjustment: Tasks 4 and 10.
- Templates, public assets, template strip and gallery: Tasks 4, 8, 9, and 10.
- Qwen-Image adapter and real smoke script: Task 5.
- Private R2 storage, signed downloads, public template bucket: Tasks 5 and 9.
- Generation submission, Outbox, Inngest polling and retries: Tasks 6 and 7.
- Partial failure, timeout, recovery, and exactly-once refund: Tasks 4, 7, and 11.
- Works, account deletion, legal pages: Task 9.
- Admin console, audit log, initial admin promotion: Task 10.
- Rate limiting, privacy redaction, health, backup and cleanup: Tasks 6 and 11.
- Unit, integration, E2E, CI, Vercel config and runbooks: Tasks 1–12.
- Vercel Hobby-to-Pro gate and custom domain: Tasks 11 and 12 documentation and release runbook.

## Placeholder and Type Consistency Review

- Every behavior, command, file, and acceptance condition is specified; no unresolved placeholder remains.
- `chargeGeneration` always returns `{ batchId, itemIds }`.
- `refundGenerationItem` always returns `"refunded" | "already_refunded"`.
- Provider status uses `queued | processing | succeeded | failed` consistently.
- Storage drivers expose the same `putPrivate`, `putPublic`, `getSignedUrl`, `delete`, and `getObject` methods.
- Batch terminal states are `completed | partially_failed | failed`; item terminal states are `succeeded | failed`.
- Outbox event IDs are reused for Inngest idempotency; welcome, consume, and refund ledger keys are unique and immutable.
