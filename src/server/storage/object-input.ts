import { StorageValidationError, type PutObjectInput } from "./types";

const ALLOWED_CONTENT_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

const OBJECT_KEY_SEGMENT = /^[A-Za-z0-9._-]+$/;

export function assertSafeObjectKey(key: string) {
  if (!key || key.length > 512 || key.includes("\\")) {
    throw new StorageValidationError();
  }

  const segments = key.split("/");
  if (
    segments.some(
      (segment) =>
        !segment || segment === "." || segment === ".." || !OBJECT_KEY_SEGMENT.test(segment),
    )
  ) {
    throw new StorageValidationError();
  }

  return key;
}

export function normalizeImageContentType(contentType: string) {
  const normalized = contentType.split(";", 1)[0]?.trim().toLowerCase();
  if (!normalized || !ALLOWED_CONTENT_TYPES.has(normalized)) {
    throw new StorageValidationError();
  }
  return normalized;
}

export function preparePutObject(input: PutObjectInput) {
  const key = assertSafeObjectKey(input.key);
  if (!Buffer.isBuffer(input.body) || input.body.byteLength === 0) {
    throw new StorageValidationError();
  }

  const contentType = normalizeImageContentType(input.contentType);
  const contentLength = input.contentLength ?? input.body.byteLength;
  if (
    !Number.isSafeInteger(contentLength) ||
    contentLength <= 0 ||
    contentLength !== input.body.byteLength
  ) {
    throw new StorageValidationError();
  }

  return {
    key,
    body: input.body,
    contentType,
    contentLength,
  };
}
