import { SUPPORTED_LOCALES } from "@/config/product";

const INTERNAL_ORIGIN = "http://internal";

export function safeReturnPath(
  candidate: string | null | undefined,
  fallbackLocale: (typeof SUPPORTED_LOCALES)[number] = "zh-CN",
): string {
  const fallbackPath = `/${fallbackLocale}`;
  if (!candidate) return fallbackPath;

  try {
    const url = new URL(candidate, INTERNAL_ORIGIN);
    if (url.origin !== INTERNAL_ORIGIN) return fallbackPath;

    const locale = url.pathname.split("/")[1];
    if (!locale || !SUPPORTED_LOCALES.some((supported) => supported === locale)) {
      return fallbackPath;
    }

    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallbackPath;
  }
}
