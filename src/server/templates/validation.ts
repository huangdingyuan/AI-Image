import { z } from "zod";
import { ALLOWED_ASPECT_RATIOS } from "@/config/product";

const templateFields = {
  slug: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must use lowercase words separated by hyphens"),
  titleZh: z.string().trim().min(1).max(120),
  titleEn: z.string().trim().min(1).max(120),
  descriptionZh: z.string().trim().min(1).max(500),
  descriptionEn: z.string().trim().min(1).max(500),
  promptPrefix: z.string().trim().min(1).max(1000),
  defaultRatio: z.enum(ALLOWED_ASPECT_RATIOS),
  coverKey: z.string().trim().min(1).max(512),
  enabled: z.boolean(),
  sortOrder: z.number().int().min(0).max(10000),
};

const actorId = z.string().trim().min(1);
const reason = z
  .string()
  .max(500)
  .refine((value) => value.trim().length > 0, { message: "Reason is required" });

export const createTemplateInputSchema = z
  .object({
    actorId,
    reason,
    ...templateFields,
    enabled: templateFields.enabled.default(true),
    sortOrder: templateFields.sortOrder.default(0),
  })
  .strict();

const updateTemplateFields = {
  slug: templateFields.slug.optional(),
  titleZh: templateFields.titleZh.optional(),
  titleEn: templateFields.titleEn.optional(),
  descriptionZh: templateFields.descriptionZh.optional(),
  descriptionEn: templateFields.descriptionEn.optional(),
  promptPrefix: templateFields.promptPrefix.optional(),
  defaultRatio: templateFields.defaultRatio.optional(),
  coverKey: templateFields.coverKey.optional(),
  enabled: templateFields.enabled.optional(),
  sortOrder: templateFields.sortOrder.optional(),
};

export const updateTemplateInputSchema = z
  .object({
    actorId,
    id: z.uuid(),
    reason,
    ...updateTemplateFields,
  })
  .strict()
  .refine(
    (input) =>
      Object.entries(input).some(
        ([key, value]) =>
          key !== "actorId" && key !== "id" && key !== "reason" && value !== undefined,
      ),
    { message: "At least one template field must be updated" },
  );

export const setTemplateEnabledInputSchema = z
  .object({
    actorId,
    id: z.uuid(),
    enabled: z.boolean(),
    reason,
  })
  .strict();

export type CreateTemplateInput = z.input<typeof createTemplateInputSchema>;
export type UpdateTemplateInput = z.input<typeof updateTemplateInputSchema>;
export type SetTemplateEnabledInput = z.input<typeof setTemplateEnabledInputSchema>;
