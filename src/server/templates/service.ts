import { and, asc, eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { adminAuditLog, outboxEvent, template, user } from "@/server/db/schema";
import type { DbTransaction } from "@/server/db/types";
import {
  createTemplateInputSchema,
  setTemplateEnabledInputSchema,
  updateTemplateInputSchema,
  type CreateTemplateInput,
  type SetTemplateEnabledInput,
  type UpdateTemplateInput,
} from "./validation";

export class TemplateAuthorizationError extends Error {
  readonly code = "FORBIDDEN";

  constructor(message = "FORBIDDEN") {
    super(message);
    this.name = "TemplateAuthorizationError";
  }
}

export class TemplateNotFoundError extends Error {
  readonly code = "template_not_found";

  constructor(message = "TEMPLATE_NOT_FOUND") {
    super(message);
    this.name = "TemplateNotFoundError";
  }
}

export const TEMPLATE_COVER_CLEANUP_EVENT = "template/cover.cleanup";

async function requireActiveAdmin(tx: DbTransaction, actorId: string) {
  const [actor] = await tx
    .select({ role: user.role, disabledAt: user.disabledAt })
    .from(user)
    .where(eq(user.id, actorId))
    .limit(1);

  if (!actor || actor.role !== "admin" || actor.disabledAt !== null) {
    throw new TemplateAuthorizationError();
  }
}

export async function listEnabledTemplates() {
  return db
    .select()
    .from(template)
    .where(eq(template.enabled, true))
    .orderBy(asc(template.sortOrder), asc(template.createdAt), asc(template.id));
}

export async function getEnabledTemplateCover(slug: string): Promise<{ coverKey: string }> {
  const parsedSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? slug : null;
  if (!parsedSlug) throw new TemplateNotFoundError();

  const [row] = await db
    .select({ coverKey: template.coverKey })
    .from(template)
    .where(and(eq(template.slug, parsedSlug), eq(template.enabled, true)))
    .limit(1);
  if (!row) throw new TemplateNotFoundError();
  return row;
}

export async function createTemplate(input: CreateTemplateInput) {
  const parsed = createTemplateInputSchema.parse(input);
  const { actorId, reason, ...values } = parsed;

  return db.transaction(async (tx) => {
    await requireActiveAdmin(tx, actorId);
    const [created] = await tx.insert(template).values(values).returning();
    if (!created) throw new Error("Failed to create template");

    await tx.insert(adminAuditLog).values({
      actorId,
      action: "template.create",
      targetType: "template",
      targetId: created.id,
      reason,
      metadata: {
        slug: created.slug,
        enabled: created.enabled,
        sortOrder: created.sortOrder,
      },
    });
    return created;
  });
}

export async function updateTemplate(input: UpdateTemplateInput) {
  const parsed = updateTemplateInputSchema.parse(input);
  const { actorId, id, reason, ...changes } = parsed;

  return db.transaction(async (tx) => {
    await requireActiveAdmin(tx, actorId);
    const [existing] = await tx
      .select({ coverKey: template.coverKey })
      .from(template)
      .where(eq(template.id, id))
      .limit(1)
      .for("update");
    if (!existing) throw new TemplateNotFoundError();

    const updatedAt = new Date();
    const [updated] = await tx
      .update(template)
      .set({ ...changes, updatedAt })
      .where(eq(template.id, id))
      .returning();
    if (!updated) throw new TemplateNotFoundError();

    await tx.insert(adminAuditLog).values({
      actorId,
      action: "template.update",
      targetType: "template",
      targetId: updated.id,
      reason,
      metadata: {
        fields: Object.keys(changes),
        slug: updated.slug,
      },
    });
    if (changes.coverKey && changes.coverKey !== existing.coverKey) {
      await tx.insert(outboxEvent).values({
        eventName: TEMPLATE_COVER_CLEANUP_EVENT,
        payload: {
          templateId: updated.id,
          objectKey: existing.coverKey,
          visibility: "public",
          replacedAt: updatedAt.toISOString(),
        },
      });
    }
    return updated;
  });
}

export async function setTemplateEnabled(input: SetTemplateEnabledInput) {
  const parsed = setTemplateEnabledInputSchema.parse(input);
  const { actorId, id, enabled, reason } = parsed;

  return db.transaction(async (tx) => {
    await requireActiveAdmin(tx, actorId);
    const [updated] = await tx
      .update(template)
      .set({ enabled, updatedAt: new Date() })
      .where(eq(template.id, id))
      .returning();
    if (!updated) throw new TemplateNotFoundError();

    await tx.insert(adminAuditLog).values({
      actorId,
      action: enabled ? "template.enable" : "template.disable",
      targetType: "template",
      targetId: updated.id,
      reason,
      metadata: { slug: updated.slug },
    });
    return updated;
  });
}
