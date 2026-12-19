import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { MAX_IMAGE_BYTES, validateGeneratedImage } from "@/server/storage/image-validation";

describe("validateGeneratedImage", () => {
  let validPng: Buffer;
  let validJpeg: Buffer;
  let validWebp: Buffer;
  let onePixelPng: Buffer;
  let tooSmallPng: Buffer;
  let maxDimensionPng: Buffer;
  let tooLargeDimensionPng: Buffer;

  beforeAll(async () => {
    [
      validPng,
      validJpeg,
      validWebp,
      onePixelPng,
      tooSmallPng,
      maxDimensionPng,
      tooLargeDimensionPng,
    ] = await Promise.all([
      sharp({ create: { width: 64, height: 64, channels: 3, background: "#336699" } })
        .png()
        .toBuffer(),
      sharp({ create: { width: 64, height: 64, channels: 3, background: "#336699" } })
        .jpeg()
        .toBuffer(),
      sharp({ create: { width: 64, height: 64, channels: 3, background: "#336699" } })
        .webp()
        .toBuffer(),
      sharp({ create: { width: 1, height: 1, channels: 3, background: "#336699" } })
        .png()
        .toBuffer(),
      sharp({ create: { width: 63, height: 63, channels: 3, background: "#336699" } })
        .png()
        .toBuffer(),
      sharp({ create: { width: 8192, height: 64, channels: 3, background: "#336699" } })
        .png()
        .toBuffer(),
      sharp({ create: { width: 8193, height: 64, channels: 3, background: "#336699" } })
        .png()
        .toBuffer(),
    ]);
  });

  it.each([
    ["PNG", "image/png", "png"],
    ["JPEG", "image/jpeg", "jpeg"],
    ["WebP", "image/webp", "webp"],
  ] as const)("accepts a valid 64px %s image", async (_name, declaredType, expectedFormat) => {
    const buffer = { png: validPng, jpeg: validJpeg, webp: validWebp }[expectedFormat];

    await expect(validateGeneratedImage(buffer, declaredType)).resolves.toEqual({
      contentType: declaredType,
      extension: expectedFormat,
      width: 64,
      height: 64,
      byteLength: buffer.byteLength,
    });
  });

  it("rejects text even when it claims to be a PNG", async () => {
    await expect(
      validateGeneratedImage(Buffer.from("this is not an image"), "image/png"),
    ).rejects.toMatchObject({ code: "invalid_image" });
  });

  it("rejects a valid PNG whose declared MIME type disagrees", async () => {
    await expect(validateGeneratedImage(validPng, "image/jpeg")).rejects.toMatchObject({
      code: "invalid_image",
    });
  });

  it("rejects unsupported declared MIME types", async () => {
    await expect(validateGeneratedImage(validPng, "image/gif")).rejects.toMatchObject({
      code: "invalid_image",
    });
  });

  it("accepts a missing declared MIME type when the bytes and metadata are valid", async () => {
    await expect(validateGeneratedImage(validPng, null)).resolves.toMatchObject({
      contentType: "image/png",
      width: 64,
      height: 64,
    });
  });

  it("rejects a corrupt image with valid magic bytes", async () => {
    const corruptPng = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from("not a complete png"),
    ]);

    await expect(validateGeneratedImage(corruptPng, "image/png")).rejects.toMatchObject({
      code: "invalid_image",
    });
  });

  it.each([
    ["a 1x1 image", () => onePixelPng],
    ["a 63x63 image", () => tooSmallPng],
    ["an image above 8192px", () => tooLargeDimensionPng],
  ])("rejects %s", async (_name, getBuffer) => {
    await expect(validateGeneratedImage(getBuffer(), "image/png")).rejects.toMatchObject({
      code: "invalid_image",
    });
  });

  it("accepts the 8192px dimension boundary", async () => {
    await expect(validateGeneratedImage(maxDimensionPng, "image/png")).resolves.toMatchObject({
      width: 8192,
      height: 64,
    });
  });

  it("rejects buffers over 20 MB before decoding", async () => {
    const oversizedPng = Buffer.concat([
      validPng,
      Buffer.alloc(MAX_IMAGE_BYTES + 1 - validPng.byteLength),
    ]);

    await expect(validateGeneratedImage(oversizedPng, "image/png")).rejects.toMatchObject({
      code: "invalid_image",
    });
  });
});
