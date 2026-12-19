import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { describe, expect, it, vi } from "vitest";
import { createObjectStorage } from "@/server/storage/factory";
import { createFakeStorage, FAKE_STORAGE_ROOT } from "@/server/storage/fake";
import { createR2Storage, type R2Send } from "@/server/storage/r2";
import { StorageValidationError } from "@/server/storage/types";

const r2Config = {
  accountId: "test-account",
  accessKeyId: "test-access",
  secretAccessKey: "test-secret",
  privateBucket: "private-bucket",
  publicBucket: "public-bucket",
};

async function streamToBuffer(stream: Readable) {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

describe("R2 object storage", () => {
  it("rejects identical private and public bucket names before creating a client", () => {
    expect(() =>
      createR2Storage({
        ...r2Config,
        publicBucket: r2Config.privateBucket,
      }),
    ).toThrow(StorageValidationError);
  });

  it("writes private images to the private bucket with an explicit MIME and length", async () => {
    const send = vi.fn<R2Send>().mockResolvedValue({});
    const storage = createR2Storage(r2Config, send);
    const body = Buffer.from("private image bytes");

    await expect(
      storage.putPrivate({
        key: "works/user-1/item-1.png",
        body,
        contentType: "image/png",
      }),
    ).resolves.toEqual({ key: "works/user-1/item-1.png" });

    const command = send.mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect((command as PutObjectCommand).input).toEqual({
      Bucket: "private-bucket",
      Key: "works/user-1/item-1.png",
      Body: body,
      ContentType: "image/png",
      ContentLength: body.byteLength,
    });
  });

  it("writes public templates only to the public bucket", async () => {
    const send = vi.fn<R2Send>().mockResolvedValue({});
    const storage = createR2Storage(r2Config, send);
    const body = Buffer.from("public image bytes");

    await storage.putPublic({
      key: "templates/cover.webp",
      body,
      contentType: "image/webp",
    });

    const command = send.mock.calls[0]?.[0];
    expect((command as PutObjectCommand).input.Bucket).toBe("public-bucket");
    expect((command as PutObjectCommand).input.Key).toBe("templates/cover.webp");
  });

  it("streams objects from the selected bucket", async () => {
    const send = vi.fn<R2Send>().mockResolvedValue({
      Body: Readable.from(Buffer.from("object bytes")),
      ContentType: "image/jpeg",
      ContentLength: 12,
    });
    const storage = createR2Storage(r2Config, send);

    const stored = await storage.getObject("templates/cover.jpg", "public");

    expect(stored).toMatchObject({
      contentType: "image/jpeg",
      contentLength: 12,
    });
    expect(await streamToBuffer(stored.body)).toEqual(Buffer.from("object bytes"));
    const command = send.mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(GetObjectCommand);
    expect((command as GetObjectCommand).input).toEqual({
      Bucket: "public-bucket",
      Key: "templates/cover.jpg",
    });
  });

  it("deletes objects from the selected bucket", async () => {
    const send = vi.fn<R2Send>().mockResolvedValue({});
    const storage = createR2Storage(r2Config, send);

    await storage.delete("works/user-1/item-1.png");

    const command = send.mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(DeleteObjectCommand);
    expect((command as DeleteObjectCommand).input).toEqual({
      Bucket: "private-bucket",
      Key: "works/user-1/item-1.png",
    });
  });

  it("creates a 60-second signed GET URL against the R2 endpoint", async () => {
    const storage = createR2Storage(r2Config);

    const signed = new URL(await storage.getSignedUrl("works/user-1/item-1.png"));

    expect(signed.hostname).toBe("test-account.r2.cloudflarestorage.com");
    expect(signed.pathname).toContain("private-bucket");
    expect(signed.pathname).toContain("works/user-1/item-1.png");
    expect(signed.searchParams.get("X-Amz-Expires")).toBe("60");
  });

  it.each([
    ["traversal", "../secret.png"],
    ["an absolute key", "/works/item.png"],
    ["a backslash key", "works\\item.png"],
    ["an empty segment", "works//item.png"],
  ])("rejects %s before calling R2", async (_name, key) => {
    const send = vi.fn<R2Send>().mockResolvedValue({});
    const storage = createR2Storage(r2Config, send);

    await expect(
      storage.putPrivate({ key, body: Buffer.from("x"), contentType: "image/png" }),
    ).rejects.toBeInstanceOf(StorageValidationError);
    expect(send).not.toHaveBeenCalled();
  });

  it("rejects non-image content types", async () => {
    const send = vi.fn<R2Send>().mockResolvedValue({});
    const storage = createR2Storage(r2Config, send);

    await expect(
      storage.putPublic({
        key: "templates/unsafe.html",
        body: Buffer.from("<script>alert(1)</script>"),
        contentType: "text/html",
      }),
    ).rejects.toBeInstanceOf(StorageValidationError);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("fake object storage", () => {
  it("keeps private and public objects in separate local buckets", async () => {
    const namespace = `test-${randomUUID()}`;
    const storage = createFakeStorage({ namespace });
    const key = "works/user-1/item-1.png";

    await storage.putPrivate({
      key,
      body: Buffer.from("private bytes"),
      contentType: "image/png",
    });
    await storage.putPublic({
      key,
      body: Buffer.from("public bytes"),
      contentType: "image/png",
    });

    const privateObject = await storage.getObject(key, "private");
    const publicObject = await storage.getObject(key, "public");
    expect(await streamToBuffer(privateObject.body)).toEqual(Buffer.from("private bytes"));
    expect(await streamToBuffer(publicObject.body)).toEqual(Buffer.from("public bytes"));

    const privatePath = path.join(FAKE_STORAGE_ROOT, namespace, "private", key);
    const publicPath = path.join(FAKE_STORAGE_ROOT, namespace, "public", key);
    expect(existsSync(privatePath)).toBe(true);
    expect(existsSync(publicPath)).toBe(true);
    expect(await readFile(privatePath)).toEqual(Buffer.from("private bytes"));
  });

  it("deletes objects and rejects traversal outside the fake storage root", async () => {
    const namespace = `test-${randomUUID()}`;
    const storage = createFakeStorage({ namespace });
    const key = "works/user-1/item-1.png";
    await storage.putPrivate({
      key,
      body: Buffer.from("private bytes"),
      contentType: "image/png",
    });

    await storage.delete(key);
    await expect(storage.getObject(key)).rejects.toMatchObject({
      code: "storage_object_not_found",
    });
    await expect(storage.getObject("../outside.png")).rejects.toBeInstanceOf(
      StorageValidationError,
    );
  });
});

describe("storage factory", () => {
  it("selects the fake driver only from server runtime configuration", async () => {
    const storage = createObjectStorage({
      STORAGE_DRIVER: "fake",
      R2_ACCOUNT_ID: "unused",
      R2_ACCESS_KEY_ID: "unused",
      R2_SECRET_ACCESS_KEY: "unused",
      R2_PRIVATE_BUCKET: "private",
      R2_PUBLIC_BUCKET: "public",
      BETTER_AUTH_URL: "http://localhost:3000",
    });

    await storage.putPrivate({
      key: `factory-${randomUUID()}.png`,
      body: Buffer.from("factory bytes"),
      contentType: "image/png",
    });
  });
});
