import { SUPPORTED_LOCALES } from "@/config/product";

const DEFAULT_RETURN_PATH = "/zh-CN";
const INTERNAL_ORIGIN = "http://internal";

export function safeReturnPath(candidate: string | null | undefined): string {
  if (!candidate) return DEFAULT_RETURN_PATH;

  try {
    const url = new URL(candidate, INTERNAL_ORIGIN);
    if (url.origin !== INTERNAL_ORIGIN) return DEFAULT_RETURN_PATH;

    const locale = url.pathname.split("/")[1];
    if (!locale || !SUPPORTED_LOCALES.some((supported) => supported === locale)) {
      return DEFAULT_RETURN_PATH;
    }

    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return DEFAULT_RETURN_PATH;
  }
}
