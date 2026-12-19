import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import {
  StorageObjectNotFoundError,
  StorageValidationError,
  type ObjectStorage,
  type StorageVisibility,
} from "./types";
import { assertSafeObjectKey, preparePutObject } from "./object-input";

export const FAKE_STORAGE_ROOT = path.resolve(process.cwd(), ".tmp", "fake-storage");

const SIGNED_URL_TTL_SECONDS = 60;

export type FakeStorageOptions = {
  namespace?: string;
  baseUrl?: string;
};

function safeNamespace(namespace: string | undefined) {
  if (!namespace) {
    return null;
  }
  if (!/^[A-Za-z0-9-]+$/.test(namespace)) {
    throw new StorageValidationError();
  }
  return namespace;
}

function scopeDirectory(namespace: string | null, visibility: StorageVisibility) {
  const directory = path.resolve(FAKE_STORAGE_ROOT, ...(namespace ? [namespace] : []), visibility);
  const rootPrefix = `${FAKE_STORAGE_ROOT}${path.sep}`;
  if (directory !== FAKE_STORAGE_ROOT && !directory.startsWith(rootPrefix)) {
    throw new StorageValidationError();
  }
  return directory;
}

function objectPath(directory: string, key: string) {
  const target = path.resolve(directory, ...key.split("/"));
  const prefix = `${directory}${path.sep}`;
  if (!target.startsWith(prefix)) {
    throw new StorageValidationError();
  }
  return target;
}

function metadataPath(directory: string, key: string) {
  const bucket = path.basename(directory);
  const hash = createHash("sha256").update(key).digest("hex");
  return path.join(path.dirname(directory), ".metadata", bucket, `${hash}.json`);
}

export function createFakeStorage({
  namespace,
  baseUrl = "http://localhost:3000",
}: FakeStorageOptions = {}): ObjectStorage {
  const safeNamespaceValue = safeNamespace(namespace);
  const normalizedBaseUrl = baseUrl.replace(/\/+$/, "");

  async function put(
    input: Parameters<ObjectStorage["putPrivate"]>[0],
    visibility: StorageVisibility,
  ) {
    const prepared = preparePutObject(input);
    const directory = scopeDirectory(safeNamespaceValue, visibility);
    const target = objectPath(directory, prepared.key);
    const metadata = metadataPath(directory, prepared.key);

    await mkdir(path.dirname(target), { recursive: true });
    await mkdir(path.dirname(metadata), { recursive: true });
    await writeFile(target, prepared.body);
    await writeFile(
      metadata,
      JSON.stringify({
        contentType: prepared.contentType,
        contentLength: prepared.contentLength,
      }),
      "utf8",
    );

    return { key: prepared.key };
  }

  return {
    putPrivate(input) {
      return put(input, "private");
    },

    putPublic(input) {
      return put(input, "public");
    },

    async getSignedUrl(key, visibility = "private") {
      const safeKey = assertSafeObjectKey(key);
      const encodedKey = safeKey
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/");
      const expiresAt = Math.floor(Date.now() / 1000) + SIGNED_URL_TTL_SECONDS;
      return `${normalizedBaseUrl}/api/fake-storage/${visibility}/${encodedKey}?expires=${expiresAt}`;
    },

    async delete(key, visibility = "private") {
      const safeKey = assertSafeObjectKey(key);
      const directory = scopeDirectory(safeNamespaceValue, visibility);
      await Promise.all([
        rm(objectPath(directory, safeKey), { force: true }),
        rm(metadataPath(directory, safeKey), { force: true }),
      ]);
    },

    async getObject(key, visibility = "private") {
      const safeKey = assertSafeObjectKey(key);
      const directory = scopeDirectory(safeNamespaceValue, visibility);
      try {
        const [body, metadataJson] = await Promise.all([
          readFile(objectPath(directory, safeKey)),
          readFile(metadataPath(directory, safeKey), "utf8"),
        ]);
        const metadata = JSON.parse(metadataJson) as {
          contentType?: unknown;
          contentLength?: unknown;
        };

        return {
          body: Readable.from(body),
          contentType: typeof metadata.contentType === "string" ? metadata.contentType : null,
          contentLength:
            typeof metadata.contentLength === "number" ? metadata.contentLength : body.byteLength,
        };
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
          throw new StorageObjectNotFoundError();
        }
        throw error;
      }
    },
  };
}
