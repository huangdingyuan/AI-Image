// @vitest-environment node

import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { promoteAdmin } from "../../scripts/promote-admin";
import { AdminServiceError } from "@/server/admin/errors";
import {
  MAX_TEMPLATE_COVER_BYTES,
  createTemplateAsAdmin,
  listAdminTemplates,
  setTemplateEnabledAsAdmin,
  updateTemplateAsAdmin,
} from "@/server/admin/templates";
import { listAdminTasks } from "@/server/admin/tasks";
import { adjustUserCreditsAsAdmin, listAdminUsers } from "@/server/admin/users";
import { db, pool } from "@/server/db/client";
import {
  adminAuditLog,
  creditWallet,
  generationBatch,
  generationItem,
  outboxEvent,
  template,
  user,
} from "@/server/db/schema";
import type { ObjectStorage, PutObjectInput } from "@/server/storage/types";
import { clearDatabase, resetDatabase } from "./helpers";

type TestUserOptions = {
  balance?: number;
  role?: "user" | "admin";
  disabled?: boolean;
  email?: string;
};

async function createVerifiedUser(options: TestUserOptions = {}) {
  const id = randomUUID();
  const email = options.email ?? `${id}@example.com`;
  await db.insert(user).values({
    id,
    name: options.role === "admin" ? "Admin User" : "Test User",
    email,
    emailVerified: true,
    role: options.role ?? "user",
    disabledAt: options.disabled ? new Date() : null,
  });
  if (options.balance !== undefined) {
    await db.insert(creditWallet).values({ userId: id, balance: options.balance });
  }
  return { id, email };
}

async function getBalance(userId: string) {
  const [wallet] = await db
    .select({ balance: creditWallet.balance })
    .from(creditWallet)
    .where(eq(creditWallet.userId, userId))
    .limit(1);
  return wallet?.balance ?? 0;
}

async function latestAuditReason() {
  const rows = await db
    .select({ reason: adminAuditLog.reason })
    .from(adminAuditLog)
    .orderBy(asc(adminAuditLog.createdAt));
  return rows.at(-1)?.reason;
}

function templateFields(slug: string) {
  return {
    slug,
    titleZh: "电影感肖像",
    titleEn: "Cinematic Portrait",
    descriptionZh: "柔和光线下的电影感人像",
    descriptionEn: "A cinematic portrait with soft controlled lighting",
    promptPrefix: "cinematic portrait, dramatic soft light",
    defaultRatio: "3:4" as const,
    enabled: true,
    sortOrder: 20,
    reason: "Initial template curation",
  };
}

function createFakeStorage() {
  const puts: PutObjectInput[] = [];
  const deletes: Array<{ key: string; visibility?: "private" | "public" }> = [];
  const storage: ObjectStorage = {
    putPrivate: vi.fn(),
    putPublic: vi.fn(async (input) => {
      puts.push(input);
      return { key: input.key };
    }),
    getSignedUrl: vi.fn(),
    delete: vi.fn(async (key, visibility) => {
      deletes.push({ key, visibility });
    }),
    getObject: vi.fn(),
  };
  return { storage, puts, deletes };
}

beforeAll(async () => {
  await resetDatabase();
});

beforeEach(async () => {
  await clearDatabase();
});

afterAll(async () => {
  await pool.end();
});

describe("admin authorization and user management", () => {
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
    const [audit] = await db
      .select()
      .from(adminAuditLog)
      .where(eq(adminAuditLog.actorId, admin.id));
    expect(audit).toMatchObject({
      action: "credit.adjust",
      targetType: "user",
      targetId: target.id,
      reason: "beta support",
    });
  });

  it("rejects the same adjustment UUID when the actor or reason changes", async () => {
    const firstAdmin = await createVerifiedUser({ role: "admin" });
    const secondAdmin = await createVerifiedUser({ role: "admin" });
    const target = await createVerifiedUser({ balance: 5 });
    const idempotencyKey = "2fc22e7e-c7ef-4a73-8c95-c0df3307fa62";

    await adjustUserCreditsAsAdmin(firstAdmin.id, {
      userId: target.id,
      amount: 10,
      reason: "beta support",
      idempotencyKey,
    });

    await expect(
      adjustUserCreditsAsAdmin(firstAdmin.id, {
        userId: target.id,
        amount: 10,
        reason: "different reason",
        idempotencyKey,
      }),
    ).rejects.toMatchObject({ code: "idempotency_conflict" });
    await expect(
      adjustUserCreditsAsAdmin(secondAdmin.id, {
        userId: target.id,
        amount: 10,
        reason: "beta support",
        idempotencyKey,
      }),
    ).rejects.toMatchObject({ code: "idempotency_conflict" });

    expect(await getBalance(target.id)).toBe(15);
    expect(await db.select().from(adminAuditLog)).toHaveLength(1);
  });

  it("reloads an active admin for every admin read service", async () => {
    const normal = await createVerifiedUser();
    const disabledAdmin = await createVerifiedUser({ role: "admin", disabled: true });

    for (const actor of [normal, disabledAdmin]) {
      await expect(listAdminUsers(actor.id)).rejects.toThrow("FORBIDDEN");
      await expect(listAdminTemplates(actor.id)).rejects.toThrow("FORBIDDEN");
      await expect(listAdminTasks(actor.id)).rejects.toThrow("FORBIDDEN");
    }
  });

  it("searches users with safe fields and bounded pagination", async () => {
    const admin = await createVerifiedUser({ role: "admin" });
    await createVerifiedUser({
      email: "ada@sample.test",
      balance: 8,
    });
    await createVerifiedUser({
      email: "grace@sample.test",
      balance: 3,
      disabled: true,
    });
    await createVerifiedUser({ email: "other@elsewhere.test", balance: 1 });

    const page = await listAdminUsers(admin.id, {
      query: "SAMPLE.TEST",
      page: 1,
      pageSize: 1,
    });

    expect(page.users).toHaveLength(1);
    expect(page.hasMore).toBe(true);
    expect(page).toMatchObject({ page: 1, pageSize: 1 });
    expect(page.users[0]).toEqual(
      expect.objectContaining({
        id: expect.any(String),
        name: expect.any(String),
        email: expect.stringMatching(/@sample\.test$/),
        locale: "zh-CN",
        emailVerified: true,
        balance: expect.any(Number),
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      }),
    );
    expect(page.users[0].disabledAt === null || typeof page.users[0].disabledAt === "string").toBe(
      true,
    );
    expect(JSON.stringify(page)).not.toMatch(/role|password|session|accountId/i);
  });
});

describe("admin templates and upload safety", () => {
  let validPng: Buffer;

  beforeAll(async () => {
    validPng = await sharp({
      create: { width: 64, height: 64, channels: 3, background: "#336699" },
    })
      .png()
      .toBuffer();
  });

  it("writes validated public covers outside the transaction and returns no storage key", async () => {
    const admin = await createVerifiedUser({ role: "admin" });
    const fake = createFakeStorage();

    const created = await createTemplateAsAdmin(
      admin.id,
      {
        ...templateFields("audited-cover"),
        cover: {
          buffer: validPng,
          declaredType: "image/png",
          size: validPng.byteLength,
        },
      },
      { storage: fake.storage },
    );

    expect(created).not.toHaveProperty("coverKey");
    expect(created.coverUrl).toBe(`/api/admin/templates/${created.id}/cover`);
    expect(fake.puts).toHaveLength(1);
    expect(fake.puts[0]).toMatchObject({
      contentType: "image/png",
      body: validPng,
      contentLength: validPng.byteLength,
    });
    expect(fake.puts[0].key).toMatch(/^templates\/audited-cover\/[0-9a-f-]+\.png$/);

    const [row] = await db.select().from(template).where(eq(template.id, created.id));
    expect(row.coverKey).toBe(fake.puts[0].key);
    const [audit] = await db
      .select()
      .from(adminAuditLog)
      .where(eq(adminAuditLog.targetId, created.id));
    expect(audit).toMatchObject({
      actorId: admin.id,
      action: "template.create",
      reason: "Initial template curation",
    });
  });

  it("deletes an uploaded object when the template row cannot be created", async () => {
    const admin = await createVerifiedUser({ role: "admin" });
    const fake = createFakeStorage();
    await createTemplateAsAdmin(
      admin.id,
      {
        ...templateFields("duplicate-slug"),
        cover: {
          buffer: validPng,
          declaredType: "image/png",
          size: validPng.byteLength,
        },
      },
      { storage: fake.storage },
    );
    const [existing] = await db.select().from(template).where(eq(template.slug, "duplicate-slug"));

    await expect(
      createTemplateAsAdmin(
        admin.id,
        {
          ...templateFields("duplicate-slug"),
          cover: {
            buffer: validPng,
            declaredType: "image/png",
            size: validPng.byteLength,
          },
        },
        { storage: fake.storage },
      ),
    ).rejects.toMatchObject({ code: "template_exists" });

    expect(fake.deletes).toContainEqual({
      key: fake.puts[1].key,
      visibility: "public",
    });
    const [unchanged] = await db.select().from(template).where(eq(template.id, existing.id));
    expect(unchanged.coverKey).toBe(existing.coverKey);
  });

  it("rejects a cover over 10 MB before storage or database writes", async () => {
    const admin = await createVerifiedUser({ role: "admin" });
    const fake = createFakeStorage();
    const oversized = Buffer.alloc(MAX_TEMPLATE_COVER_BYTES + 1, 0);

    await expect(
      createTemplateAsAdmin(
        admin.id,
        {
          ...templateFields("oversized-cover"),
          cover: {
            buffer: oversized,
            declaredType: "image/png",
            size: oversized.byteLength,
          },
        },
        { storage: fake.storage },
      ),
    ).rejects.toMatchObject({ code: "file_too_large" });

    expect(fake.puts).toHaveLength(0);
    expect(await db.select().from(template)).toHaveLength(0);
  });

  it("rejects invalid image bytes before storage or database writes", async () => {
    const admin = await createVerifiedUser({ role: "admin" });
    const fake = createFakeStorage();
    const invalid = Buffer.from("RAW_NOT_AN_IMAGE_SECRET");

    await expect(
      createTemplateAsAdmin(
        admin.id,
        {
          ...templateFields("invalid-cover"),
          cover: {
            buffer: invalid,
            declaredType: "image/png",
            size: invalid.byteLength,
          },
        },
        { storage: fake.storage },
      ),
    ).rejects.toMatchObject({ code: "invalid_image" });

    expect(fake.puts).toHaveLength(0);
    expect(await db.select().from(template)).toHaveLength(0);
  });

  it("reloads the admin before an upload and rejects a disabled actor without storage calls", async () => {
    const admin = await createVerifiedUser({ role: "admin", disabled: true });
    const fake = createFakeStorage();

    await expect(
      createTemplateAsAdmin(
        admin.id,
        {
          ...templateFields("disabled-admin-cover"),
          cover: {
            buffer: validPng,
            declaredType: "image/png",
            size: validPng.byteLength,
          },
        },
        { storage: fake.storage },
      ),
    ).rejects.toThrow("FORBIDDEN");

    expect(fake.puts).toHaveLength(0);
    expect(await db.select().from(template)).toHaveLength(0);
  });

  it("returns a safe storage failure and leaves no template row when upload fails", async () => {
    const admin = await createVerifiedUser({ role: "admin" });
    const fake = createFakeStorage();
    vi.mocked(fake.storage.putPublic).mockRejectedValueOnce(new Error("RAW_R2_SECRET_CREDENTIAL"));

    await expect(
      createTemplateAsAdmin(
        admin.id,
        {
          ...templateFields("storage-failure"),
          cover: {
            buffer: validPng,
            declaredType: "image/png",
            size: validPng.byteLength,
          },
        },
        { storage: fake.storage },
      ),
    ).rejects.toMatchObject({ code: "storage_failed" });

    expect(await db.select().from(template)).toHaveLength(0);
  });

  it("compensates a replacement upload when a template update fails", async () => {
    const admin = await createVerifiedUser({ role: "admin" });
    const fake = createFakeStorage();
    const first = await createTemplateAsAdmin(
      admin.id,
      {
        ...templateFields("first-template"),
        cover: {
          buffer: validPng,
          declaredType: "image/png",
          size: validPng.byteLength,
        },
      },
      { storage: fake.storage },
    );
    const second = await createTemplateAsAdmin(
      admin.id,
      {
        ...templateFields("second-template"),
        cover: {
          buffer: validPng,
          declaredType: "image/png",
          size: validPng.byteLength,
        },
      },
      { storage: fake.storage },
    );
    const [secondBefore] = await db.select().from(template).where(eq(template.id, second.id));

    await expect(
      updateTemplateAsAdmin(
        admin.id,
        {
          id: second.id,
          slug: first.slug,
          reason: "Try replacing the slug and cover",
          cover: {
            buffer: validPng,
            declaredType: "image/png",
            size: validPng.byteLength,
          },
        },
        { storage: fake.storage },
      ),
    ).rejects.toMatchObject({ code: "template_exists" });

    expect(fake.deletes).toContainEqual({
      key: fake.puts[2].key,
      visibility: "public",
    });
    const [secondAfter] = await db.select().from(template).where(eq(template.id, second.id));
    expect(secondAfter.coverKey).toBe(secondBefore.coverKey);
  });

  it("lists disabled templates for admins without exposing cover keys", async () => {
    const admin = await createVerifiedUser({ role: "admin" });
    const fake = createFakeStorage();
    const created = await createTemplateAsAdmin(
      admin.id,
      {
        ...templateFields("disabled-template"),
        enabled: false,
        cover: {
          buffer: validPng,
          declaredType: "image/png",
          size: validPng.byteLength,
        },
      },
      { storage: fake.storage },
    );

    const result = await listAdminTemplates(admin.id, { query: "disabled" });
    expect(result.templates.map((item) => item.id)).toEqual([created.id]);
    expect(result.templates[0]).toMatchObject({
      enabled: false,
      coverUrl: `/api/admin/templates/${created.id}/cover`,
    });
    expect(JSON.stringify(result)).not.toContain(fake.puts[0].key);
    expect(JSON.stringify(result)).not.toContain("coverKey");
  });

  it("replaces a cover after a successful update and queues cleanup for the previous public object", async () => {
    const admin = await createVerifiedUser({ role: "admin" });
    const fake = createFakeStorage();
    const created = await createTemplateAsAdmin(
      admin.id,
      {
        ...templateFields("replaceable-cover"),
        cover: {
          buffer: validPng,
          declaredType: "image/png",
          size: validPng.byteLength,
        },
      },
      { storage: fake.storage },
    );
    const [before] = await db.select().from(template).where(eq(template.id, created.id));

    const updated = await updateTemplateAsAdmin(
      admin.id,
      {
        id: created.id,
        titleEn: "Updated Editorial",
        reason: "Refresh the gallery presentation",
        cover: {
          buffer: validPng,
          declaredType: "image/png",
          size: validPng.byteLength,
        },
      },
      { storage: fake.storage },
    );

    const [after] = await db.select().from(template).where(eq(template.id, created.id));
    expect(updated.titleEn).toBe("Updated Editorial");
    expect(after.coverKey).not.toBe(before.coverKey);
    expect(fake.deletes).toHaveLength(0);
    const cleanup = await db
      .select()
      .from(outboxEvent)
      .where(eq(outboxEvent.eventName, "template/cover.cleanup"));
    expect(cleanup).toHaveLength(1);
    expect(cleanup[0]).toMatchObject({
      status: "pending",
      payload: {
        templateId: created.id,
        objectKey: before.coverKey,
        visibility: "public",
      },
    });
    expect(JSON.stringify(updated)).not.toContain(after.coverKey);
  });

  it("locks the actual previous cover during overlapping replacements before queuing cleanup", async () => {
    const admin = await createVerifiedUser({ role: "admin" });
    const fake = createFakeStorage();
    const created = await createTemplateAsAdmin(
      admin.id,
      {
        ...templateFields("overlapping-cover"),
        cover: {
          buffer: validPng,
          declaredType: "image/png",
          size: validPng.byteLength,
        },
      },
      { storage: fake.storage },
    );
    const [before] = await db.select().from(template).where(eq(template.id, created.id));

    const uploadedKeys: string[] = [];
    let releaseBoth!: () => void;
    const bothUploaded = new Promise<void>((resolve) => {
      releaseBoth = resolve;
    });
    const deleteSpy = vi.fn(async () => undefined);
    const barrierStorage: ObjectStorage = {
      ...fake.storage,
      putPublic: vi.fn(async (input) => {
        uploadedKeys.push(input.key);
        if (uploadedKeys.length === 2) releaseBoth();
        await bothUploaded;
        return { key: input.key };
      }),
      delete: deleteSpy,
    };

    await Promise.all([
      updateTemplateAsAdmin(
        admin.id,
        {
          id: created.id,
          reason: "First overlapping replacement",
          cover: {
            buffer: validPng,
            declaredType: "image/png",
            size: validPng.byteLength,
          },
        },
        { storage: barrierStorage },
      ),
      updateTemplateAsAdmin(
        admin.id,
        {
          id: created.id,
          reason: "Second overlapping replacement",
          cover: {
            buffer: validPng,
            declaredType: "image/png",
            size: validPng.byteLength,
          },
        },
        { storage: barrierStorage },
      ),
    ]);

    const [after] = await db.select().from(template).where(eq(template.id, created.id));
    const losingUploadedKey = uploadedKeys.find((key) => key !== after.coverKey);
    expect(losingUploadedKey).toBeTruthy();
    expect(deleteSpy).not.toHaveBeenCalled();

    const cleanup = await db
      .select()
      .from(outboxEvent)
      .where(eq(outboxEvent.eventName, "template/cover.cleanup"));
    expect(cleanup).toHaveLength(2);
    expect(new Set(cleanup.map((event) => event.payload.objectKey))).toEqual(
      new Set([before.coverKey, losingUploadedKey]),
    );
    expect(cleanup.every((event) => event.status === "pending")).toBe(true);
  });

  it("routes enable toggles through the audited domain service with the actor reason", async () => {
    const admin = await createVerifiedUser({ role: "admin" });
    const fake = createFakeStorage();
    const created = await createTemplateAsAdmin(
      admin.id,
      {
        ...templateFields("toggle-audit"),
        cover: {
          buffer: validPng,
          declaredType: "image/png",
          size: validPng.byteLength,
        },
      },
      { storage: fake.storage },
    );

    const disabled = await setTemplateEnabledAsAdmin(admin.id, {
      id: created.id,
      enabled: false,
      reason: "Hide campaign for review",
    });

    expect(disabled.enabled).toBe(false);
    expect(disabled).not.toHaveProperty("coverKey");
    const audits = await db
      .select()
      .from(adminAuditLog)
      .where(eq(adminAuditLog.targetId, created.id))
      .orderBy(asc(adminAuditLog.createdAt));
    expect(audits.map((entry) => entry.action)).toEqual(["template.create", "template.disable"]);
    expect(audits[1].reason).toBe("Hide campaign for review");
  });
});

describe("admin task view", () => {
  it("shows safe status aggregates without prompt content, raw errors, provider ids, or keys", async () => {
    const admin = await createVerifiedUser({ role: "admin" });
    const owner = await createVerifiedUser();
    const batchId = randomUUID();
    await db.insert(generationBatch).values({
      id: batchId,
      userId: owner.id,
      prompt: "TOP_SECRET_PROMPT_CONTENT",
      requestedCount: 2,
      cost: 2,
      idempotencyKey: randomUUID(),
      status: "partially_failed",
      completedAt: new Date(),
    });
    await db.insert(generationItem).values([
      {
        batchId,
        userId: owner.id,
        provider: "SECRET_PROVIDER_NAME",
        model: "SECRET_MODEL_NAME",
        providerTaskId: "SECRET_PROVIDER_TASK_ID",
        status: "failed",
        attempts: 3,
        errorCode: "provider_timeout",
        errorMessage: "RAW_DATABASE_OR_PROVIDER_EXCEPTION",
        objectKey: "SECRET_PRIVATE_OBJECT_KEY",
        completedAt: new Date("2026-12-19T10:00:00.000Z"),
        refundedAt: new Date("2026-12-19T10:00:01.000Z"),
      },
      {
        batchId,
        userId: owner.id,
        provider: "SECRET_PROVIDER_NAME",
        model: "SECRET_MODEL_NAME",
        providerTaskId: "SECRET_PROVIDER_TASK_ID_2",
        status: "succeeded",
        attempts: 2,
        objectKey: "SECRET_PRIVATE_OBJECT_KEY_2",
        completedAt: new Date("2026-12-19T10:00:02.000Z"),
      },
    ]);

    const result = await listAdminTasks(admin.id, { status: "partially_failed" });

    expect(result.tasks).toEqual([
      expect.objectContaining({
        batchId,
        userId: owner.id,
        status: "partially_failed",
        promptLength: "TOP_SECRET_PROMPT_CONTENT".length,
        requestedCount: 2,
        cost: 2,
        retryCount: 3,
        refundedCount: 1,
        unrefundedFailedCount: 0,
        errorCodes: ["provider_timeout"],
        itemStatusCounts: expect.objectContaining({
          queued: 0,
          succeeded: 1,
          failed: 1,
        }),
      }),
    ]);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain("TOP_SECRET_PROMPT_CONTENT");
    expect(serialized).not.toContain("SECRET_PROVIDER_TASK_ID");
    expect(serialized).not.toContain("SECRET_PRIVATE_OBJECT_KEY");
    expect(serialized).not.toContain("RAW_DATABASE_OR_PROVIDER_EXCEPTION");
    expect(serialized).not.toContain("SECRET_PROVIDER_NAME");
    expect(serialized).not.toContain("SECRET_MODEL_NAME");
  });
});

describe("admin promotion script", () => {
  it("requires an explicit production confirmation and updates one normalized email", async () => {
    const target = await createVerifiedUser({
      email: "promote-me@example.com",
      role: "user",
    });
    await createVerifiedUser({
      email: "promote-me-extra@example.com",
      role: "user",
    });

    await expect(
      promoteAdmin({
        email: "  PROMOTE-ME@EXAMPLE.COM ",
        vercelEnv: "production",
        database: db,
      }),
    ).rejects.toMatchObject({ code: "PRODUCTION_CONFIRMATION_REQUIRED" });

    const promoted = await promoteAdmin({
      email: "  PROMOTE-ME@EXAMPLE.COM ",
      vercelEnv: "production",
      confirmProd: true,
      database: db,
    });

    expect(promoted).toEqual({ id: target.id, email: target.email });
    const rows = await db
      .select({ email: user.email, role: user.role })
      .from(user)
      .orderBy(asc(user.email));
    expect(rows).toEqual([
      { email: "promote-me-extra@example.com", role: "user" },
      { email: "promote-me@example.com", role: "admin" },
    ]);
  });

  it("rejects a missing exact normalized email without updating another account", async () => {
    await createVerifiedUser({ email: "prefix@example.com", role: "user" });

    await expect(
      promoteAdmin({
        email: "prefix@example.com.extra",
        vercelEnv: "preview",
        database: db,
      }),
    ).rejects.toMatchObject({ code: "ADMIN_USER_NOT_FOUND" });
  });
});

describe("admin service error contract", () => {
  it("uses stable safe error codes", () => {
    const error = new AdminServiceError("template_exists");
    expect(error.code).toBe("template_exists");
    expect(error.message).toBe("template_exists");
  });
});
