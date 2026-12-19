import type { Readable } from "node:stream";

export type StorageVisibility = "private" | "public";

export type PutObjectInput = {
  key: string;
  body: Buffer;
  contentType: string;
  contentLength?: number;
};

export type PutObjectResult = {
  key: string;
};

export type StoredObject = {
  body: Readable;
  contentType: string | null;
  contentLength: number | null;
};

export interface ObjectStorage {
  putPrivate(input: PutObjectInput): Promise<PutObjectResult>;
  putPublic(input: PutObjectInput): Promise<PutObjectResult>;
  getSignedUrl(key: string, visibility?: StorageVisibility): Promise<string>;
  delete(key: string, visibility?: StorageVisibility): Promise<void>;
  getObject(key: string, visibility?: StorageVisibility): Promise<StoredObject>;
}

export class StorageValidationError extends Error {
  readonly code = "invalid_storage_object";

  constructor(message = "Invalid storage object") {
    super(message);
    this.name = "StorageValidationError";
  }
}

export class StorageObjectNotFoundError extends Error {
  readonly code = "storage_object_not_found";

  constructor() {
    super("Storage object not found");
    this.name = "StorageObjectNotFoundError";
  }
}
