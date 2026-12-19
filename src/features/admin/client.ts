import type { SupportedLocale } from "@/config/product";
import type { AppMessages } from "@/features/i18n/messages";

export const MAX_ADMIN_COVER_BYTES = 10 * 1024 * 1024;

export function createAdminIdempotencyKey() {
  if (typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`;
}

export async function responseErrorCode(response: Response) {
  try {
    const body: unknown = await response.json();
    if (
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof (body as { error?: unknown }).error === "string"
    ) {
      return (body as { error: string }).error;
    }
  } catch {
    // Fall back to HTTP status handling.
  }
  if (response.status === 401) return "unauthorized";
  if (response.status === 403) return "forbidden";
  return "generic";
}

export function adminErrorMessage(code: string, copy: AppMessages["AdminPage"]["errors"]) {
  if (code === "unauthorized") return copy.unauthorized;
  if (code === "forbidden") return copy.forbidden;
  if (code === "invalid_input" || code === "payload_too_large") return copy.invalid_input;
  if (code === "invalid_image") return copy.invalid_image;
  if (code === "file_too_large") return copy.file_too_large;
  if (code === "template_exists") return copy.template_exists;
  if (code === "insufficient_credits") return copy.insufficient_credits;
  if (code === "idempotency_conflict") return copy.idempotency_conflict;
  if (code === "storage_failed") return copy.storage_failed;
  return copy.generic;
}

export function formatAdminDate(value: string | null, locale: SupportedLocale) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
