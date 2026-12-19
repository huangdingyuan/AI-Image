// @vitest-environment node

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  requireAdmin: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  consoleProps: null as { locale: string } | null,
}));

vi.mock("next-intl", () => ({
  hasLocale: (locales: readonly string[], locale: string) => locales.includes(locale),
}));

vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
  notFound: mocks.notFound,
}));

vi.mock("@/server/auth/guards", () => ({
  getSession: mocks.getSession,
  requireAdmin: mocks.requireAdmin,
}));

vi.mock("@/components/admin/admin-console", () => ({
  AdminConsole: (props: { locale: string }) => {
    mocks.consoleProps = props;
    return createElement("div", null, "admin-console");
  },
}));

import AdminPage from "@/app/[locale]/admin/page";

beforeEach(() => {
  mocks.getSession.mockReset();
  mocks.requireAdmin.mockReset();
  mocks.redirect.mockClear();
  mocks.notFound.mockClear();
  mocks.consoleProps = null;
});

describe("admin page authorization", () => {
  it("redirects unauthenticated visitors to the localized login page", async () => {
    mocks.getSession.mockResolvedValue(null);

    await expect(AdminPage({ params: Promise.resolve({ locale: "en" }) })).rejects.toThrow(
      "NEXT_REDIRECT:/en/login?returnTo=%2Fen%2Fadmin",
    );
    expect(mocks.consoleProps).toBeNull();
  });

  it("returns not found for an authenticated non-admin before rendering the console", async () => {
    mocks.getSession.mockResolvedValue({
      user: { id: "user-1", role: "user", disabledAt: null },
    });

    await expect(AdminPage({ params: Promise.resolve({ locale: "en" }) })).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(mocks.requireAdmin).not.toHaveBeenCalled();
    expect(mocks.consoleProps).toBeNull();
  });

  it("returns not found when the server admin guard rejects a stale role", async () => {
    mocks.getSession.mockResolvedValue({
      user: { id: "admin-1", role: "admin", disabledAt: null },
    });
    mocks.requireAdmin.mockRejectedValue(new Error("FORBIDDEN"));

    await expect(AdminPage({ params: Promise.resolve({ locale: "zh-CN" }) })).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(mocks.consoleProps).toBeNull();
  });

  it("renders the console only after both page-level guards pass", async () => {
    mocks.getSession.mockResolvedValue({
      user: { id: "admin-1", role: "admin", disabledAt: null },
    });
    mocks.requireAdmin.mockResolvedValue({ id: "admin-1", role: "admin" });

    const page = await AdminPage({ params: Promise.resolve({ locale: "en" }) });
    const html = renderToStaticMarkup(page);

    expect(html).toContain("admin-console");
    expect(mocks.consoleProps).toEqual({ locale: "en" });
    expect(mocks.requireAdmin).toHaveBeenCalledTimes(1);
  });
});
