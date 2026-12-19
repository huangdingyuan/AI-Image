import { describe, expect, it } from "vitest";
import { parseEnv } from "@/server/env";

const approvedEnv = {
  DATABASE_URL: "postgres://postgres:postgres@localhost:54329/ai_image_test",
  BETTER_AUTH_SECRET: "a-secret-that-is-at-least-32-characters",
  BETTER_AUTH_URL: "http://localhost:3000",
  QWEN_API_KEY: "qwen-key",
  R2_ACCOUNT_ID: "account-id",
  R2_ACCESS_KEY_ID: "access-key",
  R2_SECRET_ACCESS_KEY: "secret-key",
  R2_PRIVATE_BUCKET: "private-bucket",
  R2_PUBLIC_BUCKET: "public-bucket",
  RESEND_API_KEY: "resend-key",
  EMAIL_FROM: "noreply@example.com",
  UPSTASH_REDIS_REST_URL: "https://redis.example.com",
  UPSTASH_REDIS_REST_TOKEN: "redis-token",
  INNGEST_EVENT_KEY: "event-key",
  INNGEST_SIGNING_KEY: "signing-key",
} as unknown as NodeJS.ProcessEnv;

describe("parseEnv", () => {
  it("parses every approved variable and applies runtime defaults", () => {
    expect(parseEnv(approvedEnv)).toEqual({
      ...approvedEnv,
      QWEN_API_BASE_URL: "https://dashscope-intl.aliyuncs.com",
      QWEN_MODEL: "qwen-image-2.1-turbo",
      IMAGE_PROVIDER: "qwen",
      STORAGE_DRIVER: "r2",
      EMAIL_DRIVER: "resend",
    });
  });

  it("accepts fake drivers and an optional Sentry DSN", () => {
    const parsed = parseEnv({
      ...approvedEnv,
      QWEN_API_BASE_URL: "https://workspace.ap-southeast-1.maas.aliyuncs.com",
      QWEN_MODEL: "qwen-image-custom",
      IMAGE_PROVIDER: "fake",
      STORAGE_DRIVER: "fake",
      EMAIL_DRIVER: "fake",
      SENTRY_DSN: "https://key@sentry.example.com/1",
    });

    expect(parsed.QWEN_API_BASE_URL).toBe("https://workspace.ap-southeast-1.maas.aliyuncs.com");
    expect(parsed.QWEN_MODEL).toBe("qwen-image-custom");
    expect(parsed.IMAGE_PROVIDER).toBe("fake");
    expect(parsed.STORAGE_DRIVER).toBe("fake");
    expect(parsed.EMAIL_DRIVER).toBe("fake");
    expect(parsed.SENTRY_DSN).toBe("https://key@sentry.example.com/1");
  });

  it.each([
    ["a missing database URL", { ...approvedEnv, DATABASE_URL: undefined }],
    ["a short auth secret", { ...approvedEnv, BETTER_AUTH_SECRET: "short" }],
    ["an invalid sender email", { ...approvedEnv, EMAIL_FROM: "not-an-email" }],
    ["an invalid Qwen API base URL", { ...approvedEnv, QWEN_API_BASE_URL: "not-a-url" }],
    ["an unsupported image provider", { ...approvedEnv, IMAGE_PROVIDER: "other" }],
    ["an unsupported storage driver", { ...approvedEnv, STORAGE_DRIVER: "other" }],
    ["an unsupported email driver", { ...approvedEnv, EMAIL_DRIVER: "other" }],
  ])("rejects %s", (_name, source) => {
    expect(() => parseEnv(source)).toThrow();
  });
});
