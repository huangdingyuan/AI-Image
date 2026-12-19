import { z } from "zod";
import { ALLOWED_ASPECT_RATIOS, PRODUCT_RULES } from "@/config/product";

export const generationRequestSchema = z
  .object({
    userId: z.string().trim().min(1),
    prompt: z.string().trim().min(1).max(PRODUCT_RULES.maxPromptLength),
    aspectRatio: z.enum(ALLOWED_ASPECT_RATIOS),
    count: z.number().int().min(1).max(PRODUCT_RULES.maxImagesPerBatch),
    idempotencyKey: z.uuid(),
  })
  .strict();

export type GenerationRequestInput = z.input<typeof generationRequestSchema>;
export type ParsedGenerationRequest = z.output<typeof generationRequestSchema>;
