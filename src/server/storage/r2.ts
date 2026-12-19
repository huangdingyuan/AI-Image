import { Readable } from "node:stream";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  StorageObjectNotFoundError,
  StorageValidationError,
  type ObjectStorage,
  type StorageVisibility,
} from "./types";
import { assertSafeObjectKey, preparePutObject } from "./object-input";

const SIGNED_URL_TTL_SECONDS = 60;

export type R2StorageConfig = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  privateBucket: string;
  publicBucket: string;
};

type R2Command = PutObjectCommand | GetObjectCommand | DeleteObjectCommand;
export type R2Send = (command: R2Command) => Promise<unknown>;

function isNotFound(error: unknown) {
  if (!error || typeof error !== "object") {
    return false;
  }
  const candidate = error as {
    name?: unknown;
    Code?: unknown;
    $metadata?: { httpStatusCode?: unknown };
  };
  return (
    candidate.name === "NoSuchKey" ||
    candidate.Code === "NoSuchKey" ||
    candidate.$metadata?.httpStatusCode === 404
  );
}

function toReadable(body: unknown) {
  if (body instanceof Readable) {
    return body;
  }
  if (body && typeof body === "object" && Symbol.asyncIterator in body) {
    return Readable.from(body as AsyncIterable<Uint8Array>);
  }
  throw new StorageObjectNotFoundError();
}

export function createR2Storage(config: R2StorageConfig, injectedSend?: R2Send): ObjectStorage {
  if (config.privateBucket === config.publicBucket) {
    throw new StorageValidationError("Private and public buckets must differ");
  }

  const client = new S3Client({
    region: "auto",
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  const send: R2Send =
    injectedSend ??
    ((command) => {
      if (command instanceof PutObjectCommand) {
        return client.send(command);
      }
      if (command instanceof GetObjectCommand) {
        return client.send(command);
      }
      return client.send(command);
    });

  function bucketFor(visibility: StorageVisibility) {
    return visibility === "public" ? config.publicBucket : config.privateBucket;
  }

  async function put(
    input: Parameters<ObjectStorage["putPrivate"]>[0],
    visibility: StorageVisibility,
  ) {
    const prepared = preparePutObject(input);
    await send(
      new PutObjectCommand({
        Bucket: bucketFor(visibility),
        Key: prepared.key,
        Body: prepared.body,
        ContentType: prepared.contentType,
        ContentLength: prepared.contentLength,
      }),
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
      return getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket: bucketFor(visibility),
          Key: safeKey,
        }),
        { expiresIn: SIGNED_URL_TTL_SECONDS },
      );
    },

    async delete(key, visibility = "private") {
      const safeKey = assertSafeObjectKey(key);
      await send(
        new DeleteObjectCommand({
          Bucket: bucketFor(visibility),
          Key: safeKey,
        }),
      );
    },

    async getObject(key, visibility = "private") {
      const safeKey = assertSafeObjectKey(key);
      try {
        const output = (await send(
          new GetObjectCommand({
            Bucket: bucketFor(visibility),
            Key: safeKey,
          }),
        )) as {
          Body?: unknown;
          ContentType?: string;
          ContentLength?: number;
        };

        return {
          body: toReadable(output.Body),
          contentType: output.ContentType ?? null,
          contentLength: output.ContentLength ?? null,
        };
      } catch (error) {
        if (isNotFound(error)) {
          throw new StorageObjectNotFoundError();
        }
        throw error;
      }
    },
  };
}
