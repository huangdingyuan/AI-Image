import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().url(),
  BETTER_AUTH_SECRET: z.string().min(32),
  BETTER_AUTH_URL: z.string().url(),
  QWEN_API_KEY: z.string().min(1),
  QWEN_API_BASE_URL: z.string().url().default("https://dashscope-intl.aliyuncs.com"),
  QWEN_MODEL: z.string().min(1).default("qwen-image-2.1-turbo"),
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
  EMAIL_DRIVER: z.enum(["resend", "fake"]).default("resend"),
});

export function parseEnv(source: NodeJS.ProcessEnv = process.env) {
  return envSchema.parse(source);
}

export const env = parseEnv();
