import { env } from "@/server/env";
import { createFakeStorage } from "./fake";
import { createR2Storage } from "./r2";
import type { ObjectStorage } from "./types";

export type StorageRuntimeConfig = {
  STORAGE_DRIVER: "r2" | "fake";
  R2_ACCOUNT_ID: string;
  R2_ACCESS_KEY_ID: string;
  R2_SECRET_ACCESS_KEY: string;
  R2_PRIVATE_BUCKET: string;
  R2_PUBLIC_BUCKET: string;
  BETTER_AUTH_URL: string;
};

export function createObjectStorage(config: StorageRuntimeConfig = env): ObjectStorage {
  if (config.STORAGE_DRIVER === "fake") {
    return createFakeStorage({ baseUrl: config.BETTER_AUTH_URL });
  }

  return createR2Storage({
    accountId: config.R2_ACCOUNT_ID,
    accessKeyId: config.R2_ACCESS_KEY_ID,
    secretAccessKey: config.R2_SECRET_ACCESS_KEY,
    privateBucket: config.R2_PRIVATE_BUCKET,
    publicBucket: config.R2_PUBLIC_BUCKET,
  });
}
