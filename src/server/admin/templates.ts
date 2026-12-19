import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db/client";
import { template } from "@/server/db/schema";
import { ImageValidationError, validateGeneratedImage } from "@/server/storage/image-validation";
import { createObjectStorage } from "@/server/storage/factory";
import {
  StorageObjectNotFoundError,
  type ObjectStorage,
  type StoredObject,
} from "@/server/storage/types";
import { createTemplate, setTemplateEnabled, updateTemplate } from "@/server/templates/service";
import {
  createTemplateInputSchema,
  updateTemplateInputSchema,
  type CreateTemplateInput,
  type SetTemplateEnabledInput,
  type UpdateTemplateInput,
} from "@/server/templates/validation";
import { requireActiveAdmin } from "./access";
import { AdminServiceError } from "./errors";

export const MAX_TEMPLATE_COVER_BYTES = 10 * 1024 * 1024;

const listAdminTemplatesSchema = z.object({
  query: z.string().trim().max(100).default(""),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(25),
});

const templateCoverSchema = z.object({
  buffer: z.instanceof(Buffer),
  declaredType: z.string().nullable(),
  size: z.number().int().nonnegative().optional(),
});

export type ListAdminTemplatesInput = z.input<typeof listAdminTemplatesSchema>;
export type TemplateCoverUpload = z.input<typeof templateCoverSchema>;
export type CreateTemplateAsAdminInput = Omit<CreateTemplateInput, "actorId" | "coverKey"> & {
  cover: TemplateCoverUpload;
};
export type UpdateTemplateAsAdminInput = Omit<
  UpdateTemplateInput,
  "actorId" | "id" | "coverKey"
> & {
  id: string;
  cover?: TemplateCoverUpload;
};

export type TemplateAdminDependencies = {
  storage?: ObjectStorage;
  validateImage?: typeof validateGeneratedImage;
};

type TemplateRow = typeof template.$inferSelect;

function toAdminTemplate(row: TemplateRow) {
  return {
    id: row.id,
    slug: row.slug,
    titleZh: row.titleZh,
    titleEn: row.titleEn,
    descriptionZh: row.descriptionZh,
    descriptionEn: row.descriptionEn,
    promptPrefix: row.promptPrefix,
    defaultRatio: row.defaultRatio,
    coverUrl: `/api/admin/templates/${row.id}/cover`,
    enabled: row.enabled,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function postgresErrorCode(error: unknown): string | null {
  let current: unknown = error;
  for (let depth = 0; depth < 4; depth += 1) {
    if (!current || typeof current !== "object") return null;
    if ("code" in current && typeof current.code === "string") return current.code;
    current = "cause" in current ? current.cause : null;
  }
  return null;
}

function mapMutationError(error: unknown) {
  if (postgresErrorCode(error) === "23505") {
    return new AdminServiceError("template_exists", "template_exists");
  }
  return error;
}

async function deleteUploadedObject(storage: ObjectStorage, key: string): Promise<void> {
  try {
    await storage.delete(key, "public");
  } catch {
    // The row mutation already failed. Never mask it with a storage cleanup detail.
  }
}

async function prepareCoverUpload(
  cover: TemplateCoverUpload,
  slug: string,
  deps: TemplateAdminDependencies,
) {
  const parsedCover = templateCoverSchema.parse(cover);
  if (parsedCover.size !== undefined && parsedCover.size > MAX_TEMPLATE_COVER_BYTES) {
    throw new AdminServiceError("file_too_large", "file_too_large");
  }
  if (parsedCover.buffer.byteLength > MAX_TEMPLATE_COVER_BYTES) {
    throw new AdminServiceError("file_too_large", "file_too_large");
  }

  const validateImage = deps.validateImage ?? validateGeneratedImage;
  let validated: Awaited<ReturnType<typeof validateGeneratedImage>>;
  try {
    validated = await validateImage(parsedCover.buffer, parsedCover.declaredType?.trim() || null);
  } catch (error) {
    if (error instanceof ImageValidationError) {
      throw new AdminServiceError("invalid_image", "invalid_image");
    }
    throw new AdminServiceError("invalid_image", "invalid_image");
  }

  const key = `templates/${slug}/${randomUUID()}.${validated.extension}`;
  const storage = deps.storage ?? createObjectStorage();
  try {
    await storage.putPublic({
      key,
      body: parsedCover.buffer,
      contentType: validated.contentType,
      contentLength: validated.byteLength,
    });
  } catch {
    throw new AdminServiceError("storage_failed", "storage_failed");
  }

  return { key, storage };
}

export async function listAdminTemplates(actorId: string, input: ListAdminTemplatesInput = {}) {
  await requireActiveAdmin(actorId);
  const parsed = listAdminTemplatesSchema.parse(input);
  const search = parsed.query.toLowerCase();
  const rows = await db
    .select({
      id: template.id,
      slug: template.slug,
      titleZh: template.titleZh,
      titleEn: template.titleEn,
      descriptionZh: template.descriptionZh,
      descriptionEn: template.descriptionEn,
      promptPrefix: template.promptPrefix,
      defaultRatio: template.defaultRatio,
      enabled: template.enabled,
      sortOrder: template.sortOrder,
      createdAt: template.createdAt,
      updatedAt: template.updatedAt,
    })
    .from(template)
    .where(
      search
        ? sql`strpos(lower(${template.slug}), ${search}) > 0 or strpos(lower(${template.titleZh}), ${search}) > 0 or strpos(lower(${template.titleEn}), ${search}) > 0`
        : undefined,
    )
    .orderBy(asc(template.sortOrder), asc(template.createdAt), asc(template.id))
    .limit(parsed.pageSize + 1)
    .offset((parsed.page - 1) * parsed.pageSize);

  const hasMore = rows.length > parsed.pageSize;
  const pageRows = hasMore ? rows.slice(0, parsed.pageSize) : rows;
  return {
    templates: pageRows.map((row) => ({
      ...row,
      coverUrl: `/api/admin/templates/${row.id}/cover`,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    })),
    page: parsed.page,
    pageSize: parsed.pageSize,
    hasMore,
  };
}

export async function createTemplateAsAdmin(
  actorId: string,
  input: CreateTemplateAsAdminInput,
  deps: TemplateAdminDependencies = {},
) {
  await requireActiveAdmin(actorId);
  const { cover, ...fields } = input;
  const parsed = createTemplateInputSchema.parse({
    ...fields,
    actorId,
    coverKey: "templates/validation/cover.png",
  });
  const { actorId: parsedActorId, coverKey: pendingCoverKey, ...values } = parsed;
  void pendingCoverKey;
  const uploaded = await prepareCoverUpload(cover, values.slug, deps);

  try {
    const created = await createTemplate({
      ...values,
      actorId: parsedActorId,
      coverKey: uploaded.key,
    });
    return toAdminTemplate(created);
  } catch (error) {
    await deleteUploadedObject(uploaded.storage, uploaded.key);
    throw mapMutationError(error);
  }
}

export async function updateTemplateAsAdmin(
  actorId: string,
  input: UpdateTemplateAsAdminInput,
  deps: TemplateAdminDependencies = {},
) {
  await requireActiveAdmin(actorId);
  const { cover, ...fields } = input;
  const parsed = updateTemplateInputSchema.parse({
    ...fields,
    actorId,
    coverKey: cover ? "templates/validation/cover.png" : undefined,
  });
  const { actorId: parsedActorId, id: templateId, coverKey: pendingCoverKey, ...values } = parsed;
  void pendingCoverKey;
  const [existing] = await db
    .select({ id: template.id, coverKey: template.coverKey })
    .from(template)
    .where(eq(template.id, templateId))
    .limit(1);
  if (!existing) {
    throw new AdminServiceError("template_not_found", "template_not_found");
  }

  if (!cover) {
    try {
      const updated = await updateTemplate({
        ...values,
        actorId: parsedActorId,
        id: templateId,
      });
      return toAdminTemplate(updated);
    } catch (error) {
      throw mapMutationError(error);
    }
  }

  const slug = values.slug ?? (await getTemplateSlug(templateId));
  const uploaded = await prepareCoverUpload(cover, slug, deps);
  try {
    const updated = await updateTemplate({
      ...values,
      actorId: parsedActorId,
      id: templateId,
      coverKey: uploaded.key,
    });
    await deleteUploadedObject(uploaded.storage, existing.coverKey);
    return toAdminTemplate(updated);
  } catch (error) {
    await deleteUploadedObject(uploaded.storage, uploaded.key);
    throw mapMutationError(error);
  }
}

async function getTemplateSlug(templateId: string) {
  const [row] = await db
    .select({ slug: template.slug })
    .from(template)
    .where(eq(template.id, templateId))
    .limit(1);
  if (!row) {
    throw new AdminServiceError("template_not_found", "template_not_found");
  }
  return row.slug;
}

export async function setTemplateEnabledAsAdmin(
  actorId: string,
  input: Omit<SetTemplateEnabledInput, "actorId">,
) {
  await requireActiveAdmin(actorId);
  const updated = await setTemplateEnabled({ ...input, actorId });
  return toAdminTemplate(updated);
}

export async function getAdminTemplateCover(
  actorId: string,
  templateId: string,
  deps: TemplateAdminDependencies = {},
): Promise<StoredObject> {
  await requireActiveAdmin(actorId);
  const parsedId = z.uuid().parse(templateId);
  const [row] = await db
    .select({ coverKey: template.coverKey })
    .from(template)
    .where(eq(template.id, parsedId))
    .limit(1);
  if (!row) {
    throw new AdminServiceError("template_not_found", "template_not_found");
  }

  const storage = deps.storage ?? createObjectStorage();
  try {
    return await storage.getObject(row.coverKey, "public");
  } catch (error) {
    if (error instanceof StorageObjectNotFoundError) {
      throw new AdminServiceError("template_not_found", "template_not_found");
    }
    throw error;
  }
}
