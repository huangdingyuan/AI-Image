// @vitest-environment node

import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { db, pool } from "@/server/db/client";
import { adminAuditLog, template, user } from "@/server/db/schema";
import {
  createTemplate,
  getEnabledTemplateCover,
  listEnabledTemplates,
  setTemplateEnabled,
  updateTemplate,
} from "@/server/templates/service";
import { seedTemplates } from "../../scripts/seed-templates";
import { clearDatabase, resetDatabase } from "./helpers";

type TestUserOptions = {
  role?: "user" | "admin";
  disabled?: boolean;
};

async function createTestUser(options: TestUserOptions = {}) {
  const userId = randomUUID();
  await db.insert(user).values({
    id: userId,
    name: options.role === "admin" ? "Admin User" : "Test User",
    email: `${userId}@example.com`,
    emailVerified: true,
    role: options.role ?? "user",
    disabledAt: options.disabled ? new Date() : null,
  });
  return userId;
}

function templateInput(actorId: string, slug: string, sortOrder = 0) {
  return {
    actorId,
    reason: "  Initial template curation  ",
    slug,
    titleZh: "电影感肖像",
    titleEn: "Cinematic Portrait",
    descriptionZh: "柔和光线下的电影感人物肖像",
    descriptionEn: "A cinematic portrait with soft controlled lighting",
    promptPrefix: "cinematic portrait, dramatic soft light",
    defaultRatio: "3:4" as const,
    coverKey: `templates/${slug}/cover.webp`,
    enabled: true,
    sortOrder,
  };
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

describe("template domain", () => {
  it("creates a bilingual template and records an admin audit entry", async () => {
    const actorId = await createTestUser({ role: "admin" });

    const created = await createTemplate(templateInput(actorId, "cinematic-portrait", 20));

    expect(created).toMatchObject({
      slug: "cinematic-portrait",
      titleZh: "电影感肖像",
      titleEn: "Cinematic Portrait",
      descriptionZh: "柔和光线下的电影感人物肖像",
      descriptionEn: "A cinematic portrait with soft controlled lighting",
      promptPrefix: "cinematic portrait, dramatic soft light",
      defaultRatio: "3:4",
      coverKey: "templates/cinematic-portrait/cover.webp",
      enabled: true,
      sortOrder: 20,
    });

    const audit = await db.select().from(adminAuditLog).where(eq(adminAuditLog.actorId, actorId));
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      action: "template.create",
      targetType: "template",
      targetId: created.id,
      reason: "  Initial template curation  ",
    });
  });

  it("lists only enabled templates in stable sort order", async () => {
    const actorId = await createTestUser({ role: "admin" });
    const second = await createTemplate(templateInput(actorId, "product-ad", 20));
    const first = await createTemplate(templateInput(actorId, "architecture-concept", 10));
    const hidden = await createTemplate(templateInput(actorId, "minimal-poster", 1));

    await setTemplateEnabled({
      actorId,
      id: hidden.id,
      enabled: false,
      reason: "  Take poster offline for review  ",
    });
    await expect(getEnabledTemplateCover(hidden.slug)).rejects.toThrow("TEMPLATE_NOT_FOUND");
    await expect(getEnabledTemplateCover(first.slug)).resolves.toEqual({
      coverKey: `templates/${first.slug}/cover.webp`,
    });
    await expect(getEnabledTemplateCover("../secrets")).rejects.toThrow("TEMPLATE_NOT_FOUND");

    const listed = await listEnabledTemplates();
    expect(listed.map((item) => item.id)).toEqual([first.id, second.id]);
    expect(listed.map((item) => item.sortOrder)).toEqual([10, 20]);

    await setTemplateEnabled({
      actorId,
      id: hidden.id,
      enabled: true,
      reason: "  Restore poster for review  ",
    });

    const audit = await db
      .select()
      .from(adminAuditLog)
      .where(eq(adminAuditLog.targetId, hidden.id))
      .orderBy(asc(adminAuditLog.createdAt));
    expect(audit.map((entry) => entry.action)).toEqual([
      "template.create",
      "template.disable",
      "template.enable",
    ]);
    expect(audit[1].reason).toBe("  Take poster offline for review  ");
    expect(audit[2].reason).toBe("  Restore poster for review  ");
  });

  it("updates bilingual fields and records the mutation", async () => {
    const actorId = await createTestUser({ role: "admin" });
    const created = await createTemplate(templateInput(actorId, "film-scene", 30));

    const updated = await updateTemplate({
      actorId,
      id: created.id,
      reason: "  Clarify film scene copy  ",
      titleZh: "电影场景",
      titleEn: "Film Scene",
      descriptionZh: "宽银幕电影场景",
      descriptionEn: "A widescreen cinematic film scene",
      sortOrder: 5,
    });

    expect(updated).toMatchObject({
      id: created.id,
      titleZh: "电影场景",
      titleEn: "Film Scene",
      descriptionZh: "宽银幕电影场景",
      descriptionEn: "A widescreen cinematic film scene",
      sortOrder: 5,
    });
    const audit = await db
      .select()
      .from(adminAuditLog)
      .where(eq(adminAuditLog.targetId, created.id));
    expect(audit.map((entry) => entry.action)).toEqual(["template.create", "template.update"]);
    expect(audit[1].reason).toBe("  Clarify film scene copy  ");
  });

  it("rejects reasonless create, update, and enable calls without changing state", async () => {
    const actorId = await createTestUser({ role: "admin" });
    const created = await createTemplate(templateInput(actorId, "reasoned-template"));
    const reasonlessCreate = {
      ...templateInput(actorId, "reasonless-template"),
    } as Partial<ReturnType<typeof templateInput>>;
    delete reasonlessCreate.reason;

    await expect(createTemplate(reasonlessCreate as never)).rejects.toBeInstanceOf(ZodError);
    await expect(
      updateTemplate({
        actorId,
        id: created.id,
        titleEn: "Reasonless Update",
      } as never),
    ).rejects.toBeInstanceOf(ZodError);
    await expect(
      setTemplateEnabled({
        actorId,
        id: created.id,
        enabled: false,
      } as never),
    ).rejects.toBeInstanceOf(ZodError);

    const rows = await db.select().from(template);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: created.id,
      titleEn: "Cinematic Portrait",
      enabled: true,
    });
    const audit = await db
      .select()
      .from(adminAuditLog)
      .where(eq(adminAuditLog.targetId, created.id));
    expect(audit).toHaveLength(1);
    expect(audit[0].reason).toBe("  Initial template curation  ");
  });

  it("rejects blank template mutation reasons", async () => {
    const actorId = await createTestUser({ role: "admin" });
    const created = await createTemplate(templateInput(actorId, "blank-reason-template"));

    await expect(
      createTemplate({
        ...templateInput(actorId, "blank-create"),
        reason: " ",
      }),
    ).rejects.toBeInstanceOf(ZodError);
    await expect(
      updateTemplate({
        actorId,
        id: created.id,
        titleEn: "Blank Reason Update",
        reason: "",
      }),
    ).rejects.toBeInstanceOf(ZodError);
    await expect(
      setTemplateEnabled({
        actorId,
        id: created.id,
        enabled: false,
        reason: "  ",
      }),
    ).rejects.toBeInstanceOf(ZodError);

    const rows = await db.select().from(template);
    expect(rows).toHaveLength(1);
    const audit = await db
      .select()
      .from(adminAuditLog)
      .where(eq(adminAuditLog.targetId, created.id));
    expect(audit).toHaveLength(1);
  });

  it("rejects invalid bilingual fields, slug, ratio, and sort order", async () => {
    const actorId = await createTestUser({ role: "admin" });
    const valid = templateInput(actorId, "valid-template");
    const invalidInputs = [
      { ...valid, titleZh: " " },
      { ...valid, titleEn: "" },
      { ...valid, descriptionZh: "" },
      { ...valid, descriptionEn: " " },
      { ...valid, slug: "Invalid Slug" },
      { ...valid, defaultRatio: "2:1" },
      { ...valid, sortOrder: 1.5 },
      { ...valid, promptPrefix: " " },
      { ...valid, coverKey: "" },
    ];

    for (const input of invalidInputs) {
      await expect(createTemplate(input as never)).rejects.toBeInstanceOf(ZodError);
    }

    const rows = await db.select().from(template);
    expect(rows).toHaveLength(0);
  });

  it("requires an active admin actor for every template mutation", async () => {
    const adminId = await createTestUser({ role: "admin" });
    const nonAdminId = await createTestUser();
    const disabledAdminId = await createTestUser({ role: "admin", disabled: true });
    const created = await createTemplate(templateInput(adminId, "audited-template"));

    for (const actorId of [nonAdminId, disabledAdminId]) {
      await expect(
        createTemplate(templateInput(actorId, `blocked-${randomUUID()}`)),
      ).rejects.toThrow("FORBIDDEN");
      await expect(
        updateTemplate({
          actorId,
          id: created.id,
          titleEn: "Blocked Update",
          reason: "Attempted update by inactive actor",
        }),
      ).rejects.toThrow("FORBIDDEN");
      await expect(
        setTemplateEnabled({
          actorId,
          id: created.id,
          enabled: false,
          reason: "Attempted disable by inactive actor",
        }),
      ).rejects.toThrow("FORBIDDEN");
    }

    const rows = await db.select().from(template);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: created.id, titleEn: "Cinematic Portrait", enabled: true });
    const audit = await db
      .select()
      .from(adminAuditLog)
      .where(eq(adminAuditLog.targetId, created.id));
    expect(audit).toHaveLength(1);
    expect(audit[0].action).toBe("template.create");
  });

  it("rejects enabling a missing template", async () => {
    const actorId = await createTestUser({ role: "admin" });

    await expect(
      setTemplateEnabled({
        actorId,
        id: randomUUID(),
        enabled: true,
        reason: "Verify missing-template handling",
      }),
    ).rejects.toThrow("TEMPLATE_NOT_FOUND");
  });

  it("seeds five deterministic templates idempotently by slug", async () => {
    await seedTemplates();
    await seedTemplates();

    const rows = await db.select().from(template).orderBy(asc(template.slug));
    expect(rows.map((row) => row.slug)).toEqual([
      "architecture-concept",
      "cinematic-portrait",
      "film-scene",
      "minimal-poster",
      "product-ad",
    ]);
    expect(rows.every((row) => row.coverKey.startsWith("templates/"))).toBe(true);
  });
});
