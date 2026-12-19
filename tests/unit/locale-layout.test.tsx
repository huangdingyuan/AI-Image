// @vitest-environment node

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  hasLocale: (locales: readonly string[], locale: string) => locales.includes(locale),
  NextIntlClientProvider: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock("next-intl/server", () => ({
  getMessages: vi.fn(async () => ({})),
  getTranslations: vi.fn(async () => (key: string) => key),
}));

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("@/server/auth/guards", () => ({
  getSession: vi.fn(async () => null),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) =>
    createElement("a", { href }, children),
}));

vi.mock("@/components/locale-switcher", () => ({
  LocaleSwitcher: () => null,
}));

vi.mock("@/components/sign-out-button", () => ({
  SignOutButton: () => null,
}));

import LocaleLayout from "@/app/[locale]/layout";

describe("LocaleLayout", () => {
  it("provides a desktop scroll container under the viewport lock", async () => {
    const element = await LocaleLayout({
      params: Promise.resolve({ locale: "en" }),
      children: createElement("main", null, "Other localized route"),
    });
    const html = renderToStaticMarkup(element);
    const shellTag = html.match(/<div[^>]*lg:h-dvh[^>]*>/)?.[0] ?? "";
    const contentTag = html.match(/<div[^>]*data-locale-content[^>]*>/)?.[0] ?? "";

    expect(shellTag).toContain("lg:overflow-hidden");
    expect(contentTag).toContain("lg:overflow-y-auto");
  });
});
