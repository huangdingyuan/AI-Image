import { ZodError } from "zod";
import {
  CreditAccountNotFoundError,
  CreditAuthorizationError,
  CreditIdempotencyConflictError,
  InsufficientCreditsError,
} from "@/server/credits/errors";
import { StorageObjectNotFoundError } from "@/server/storage/types";
import { TemplateAuthorizationError, TemplateNotFoundError } from "@/server/templates/service";
import { AdminServiceError } from "./errors";
import type { TemplateCoverUpload } from "./templates";

export const ADMIN_PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
};

const MAX_ADMIN_JSON_BYTES = 64 * 1024;
const MAX_MULTIPART_OVERHEAD_BYTES = 64 * 1024;

const templateTextFieldNames = new Set([
  "slug",
  "titleZh",
  "titleEn",
  "descriptionZh",
  "descriptionEn",
  "promptPrefix",
  "defaultRatio",
  "enabled",
  "sortOrder",
  "reason",
]);

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status, headers: ADMIN_PRIVATE_HEADERS });
}

function adminServiceErrorResponse(error: AdminServiceError) {
  if (error.code === "FORBIDDEN") return jsonError("forbidden", 403);
  if (error.code === "template_exists") return jsonError("template_exists", 409);
  if (error.code.endsWith("_not_found")) return jsonError("not_found", 404);
  if (error.code === "file_too_large") return jsonError("file_too_large", 413);
  if (error.code === "payload_too_large") return jsonError("payload_too_large", 413);
  if (error.code === "invalid_image") return jsonError("invalid_image", 400);
  if (error.code === "storage_failed") return jsonError("storage_failed", 502);
  return jsonError("invalid_input", 400);
}

export function adminErrorResponse(error: unknown) {
  if (error instanceof AdminServiceError) return adminServiceErrorResponse(error);
  if (error instanceof ZodError) return jsonError("invalid_input", 400);
  if (error instanceof CreditAuthorizationError || error instanceof TemplateAuthorizationError) {
    return jsonError("forbidden", 403);
  }
  if (error instanceof InsufficientCreditsError) {
    return jsonError("insufficient_credits", 409);
  }
  if (error instanceof CreditIdempotencyConflictError) {
    return jsonError("idempotency_conflict", 409);
  }
  if (error instanceof CreditAccountNotFoundError) {
    return jsonError("not_found", 404);
  }
  if (error instanceof TemplateNotFoundError || error instanceof StorageObjectNotFoundError) {
    return jsonError("not_found", 404);
  }
  if (error instanceof Error && error.message === "UNAUTHORIZED") {
    return jsonError("unauthorized", 401);
  }
  if (error instanceof Error && error.message === "FORBIDDEN") {
    return jsonError("forbidden", 403);
  }
  return jsonError("internal_error", 500);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requestContentLength(request: Request) {
  const header = request.headers.get("content-length");
  if (!header) return null;
  const value = Number(header);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

async function readBoundedRequestBody(
  request: Request,
  maxBytes: number,
  overflowError: AdminServiceError,
): Promise<Buffer> {
  const contentLength = requestContentLength(request);
  if (contentLength !== null && contentLength > maxBytes) {
    throw overflowError;
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  if (request.body) {
    const reader = request.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel();
          throw overflowError;
        }
        chunks.push(Buffer.from(value));
      }
    } catch (error) {
      if (error instanceof AdminServiceError) throw error;
      throw new AdminServiceError("invalid_payload", "invalid_payload");
    }
  }
  return Buffer.concat(chunks);
}

export async function readAdminJsonObject(
  request: Request,
  maxBytes = MAX_ADMIN_JSON_BYTES,
): Promise<Record<string, unknown>> {
  const rawBody = await readBoundedRequestBody(
    request,
    maxBytes,
    new AdminServiceError("payload_too_large", "payload_too_large"),
  );
  const text = rawBody.toString("utf8");

  try {
    const value: unknown = JSON.parse(text);
    if (!isRecord(value)) {
      throw new AdminServiceError("invalid_payload", "invalid_payload");
    }
    return value;
  } catch (error) {
    if (error instanceof AdminServiceError) throw error;
    throw new AdminServiceError("invalid_payload", "invalid_payload");
  }
}

function isBlobLike(value: unknown): value is Blob {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Blob).arrayBuffer === "function" &&
    typeof (value as Blob).size === "number" &&
    typeof (value as Blob).type === "string"
  );
}

export async function readTemplateMultipart(
  request: Request,
  options: {
    requireCover: boolean;
    maxCoverBytes: number;
  },
  deps: {
    parseFormData?: (request: Request) => Promise<FormData>;
  } = {},
): Promise<{ fields: Record<string, unknown>; cover?: TemplateCoverUpload }> {
  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.startsWith("multipart/form-data")) {
    throw new AdminServiceError("invalid_payload", "invalid_payload");
  }
  const rawBody = await readBoundedRequestBody(
    request,
    options.maxCoverBytes + MAX_MULTIPART_OVERHEAD_BYTES,
    new AdminServiceError("file_too_large", "file_too_large"),
  );
  if (rawBody.byteLength === 0) {
    throw new AdminServiceError("invalid_payload", "invalid_payload");
  }

  let form: FormData;
  try {
    const parsingRequest = new Request(request.url, {
      method: request.method,
      headers: request.headers,
      body: new Uint8Array(rawBody),
    });
    form = await (deps.parseFormData?.(parsingRequest) ?? parsingRequest.formData());
  } catch {
    throw new AdminServiceError("invalid_payload", "invalid_payload");
  }

  const fields: Record<string, unknown> = {};
  const seen = new Set<string>();
  let cover: TemplateCoverUpload | undefined;

  for (const [key, value] of form.entries()) {
    if (seen.has(key)) {
      throw new AdminServiceError("invalid_payload", "invalid_payload");
    }
    seen.add(key);

    if (key === "cover") {
      if (!isBlobLike(value) || cover) {
        throw new AdminServiceError("invalid_payload", "invalid_payload");
      }
      if (value.size > options.maxCoverBytes) {
        throw new AdminServiceError("file_too_large", "file_too_large");
      }
      let buffer: Buffer;
      try {
        buffer = Buffer.from(await value.arrayBuffer());
      } catch {
        throw new AdminServiceError("invalid_payload", "invalid_payload");
      }
      if (buffer.byteLength > options.maxCoverBytes) {
        throw new AdminServiceError("file_too_large", "file_too_large");
      }
      cover = {
        buffer,
        declaredType: value.type || null,
        size: value.size,
      };
      continue;
    }

    if (!templateTextFieldNames.has(key) || typeof value !== "string") {
      throw new AdminServiceError("invalid_payload", "invalid_payload");
    }
    if (key === "enabled") {
      if (value !== "true" && value !== "false") {
        throw new AdminServiceError("invalid_payload", "invalid_payload");
      }
      fields[key] = value === "true";
      continue;
    }
    if (key === "sortOrder") {
      if (value.trim() === "") {
        throw new AdminServiceError("invalid_payload", "invalid_payload");
      }
      fields[key] = Number(value);
      continue;
    }
    fields[key] = value;
  }

  if (options.requireCover && !cover) {
    throw new AdminServiceError("invalid_payload", "invalid_payload");
  }
  return { fields, ...(cover ? { cover } : {}) };
}
