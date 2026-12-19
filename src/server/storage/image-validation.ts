import sharp from "sharp";

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MIN_IMAGE_DIMENSION = 64;
export const MAX_IMAGE_DIMENSION = 8192;

type AllowedImage = {
  contentType: "image/png" | "image/jpeg" | "image/webp";
  extension: "png" | "jpeg" | "webp";
};

export type ValidatedImage = AllowedImage & {
  width: number;
  height: number;
  byteLength: number;
};

export class ImageValidationError extends Error {
  readonly code = "invalid_image";

  constructor(message = "Invalid image") {
    super(message);
    this.name = "ImageValidationError";
  }
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function detectImage(buffer: Buffer): AllowedImage | null {
  if (
    buffer.byteLength >= PNG_SIGNATURE.byteLength &&
    buffer.subarray(0, PNG_SIGNATURE.byteLength).equals(PNG_SIGNATURE)
  ) {
    return { contentType: "image/png", extension: "png" };
  }

  if (buffer.byteLength >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { contentType: "image/jpeg", extension: "jpeg" };
  }

  if (
    buffer.byteLength >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { contentType: "image/webp", extension: "webp" };
  }

  return null;
}

function normalizeDeclaredType(declaredType: string) {
  const normalized = declaredType.split(";", 1)[0]?.trim().toLowerCase();
  if (normalized !== "image/png" && normalized !== "image/jpeg" && normalized !== "image/webp") {
    throw new ImageValidationError();
  }
  return normalized;
}

async function readMetadata(buffer: Buffer) {
  try {
    return await sharp(buffer, {
      limitInputPixels: MAX_IMAGE_DIMENSION * MAX_IMAGE_DIMENSION,
      failOn: "error",
    }).metadata();
  } catch {
    throw new ImageValidationError();
  }
}

export async function validateGeneratedImage(
  buffer: Buffer,
  declaredType: string | null,
): Promise<ValidatedImage> {
  if (!Buffer.isBuffer(buffer) || buffer.byteLength === 0) {
    throw new ImageValidationError();
  }
  if (buffer.byteLength > MAX_IMAGE_BYTES) {
    throw new ImageValidationError();
  }

  const detected = detectImage(buffer);
  if (!detected) {
    throw new ImageValidationError();
  }

  if (declaredType !== null && normalizeDeclaredType(declaredType) !== detected.contentType) {
    throw new ImageValidationError();
  }

  const metadata = await readMetadata(buffer);
  const expectedSharpFormat = detected.extension === "jpeg" ? "jpeg" : detected.extension;
  if (metadata.format !== expectedSharpFormat) {
    throw new ImageValidationError();
  }

  const { width, height } = metadata;
  if (
    typeof width !== "number" ||
    typeof height !== "number" ||
    width < MIN_IMAGE_DIMENSION ||
    height < MIN_IMAGE_DIMENSION ||
    width > MAX_IMAGE_DIMENSION ||
    height > MAX_IMAGE_DIMENSION
  ) {
    throw new ImageValidationError();
  }

  return {
    ...detected,
    width,
    height,
    byteLength: buffer.byteLength,
  };
}
