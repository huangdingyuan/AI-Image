import type { SupportedLocale } from "@/config/product";
import { safeReturnPath } from "@/lib/return-path";

export function localizedPath(locale: SupportedLocale, path: string) {
  return `/${locale}${path.startsWith("/") ? path : `/${path}`}`;
}

export function loginPath(locale: SupportedLocale, returnTo?: string) {
  const safeReturn = safeReturnPath(returnTo, locale);
  return `${localizedPath(locale, "/login")}?returnTo=${encodeURIComponent(safeReturn)}`;
}

export function verificationCallbackPath(locale: SupportedLocale, returnTo?: string) {
  const safeReturn = safeReturnPath(returnTo, locale);
  return `${localizedPath(locale, "/verify-email")}?status=verified&returnTo=${encodeURIComponent(safeReturn)}`;
}

export function verificationPagePath(
  locale: SupportedLocale,
  options: { email?: string; returnTo?: string } = {},
) {
  const params = new URLSearchParams();
  if (options.email) params.set("email", options.email);
  if (options.returnTo) params.set("returnTo", safeReturnPath(options.returnTo, locale));
  const query = params.toString();
  return `${localizedPath(locale, "/verify-email")}${query ? `?${query}` : ""}`;
}
