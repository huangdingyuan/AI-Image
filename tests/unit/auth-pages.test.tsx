// @vitest-environment node

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  loginProps: null as { locale: string; returnTo: string } | null,
  getSession: vi.fn(),
  grantWelcomeCreditsForVerifiedUser: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("next-intl", () => ({
  hasLocale: (locales: readonly string[], locale: string) => locales.includes(locale),
}));

vi.mock("next/navigation", () => ({
  notFound: mocks.notFound,
  redirect: vi.fn(),
}));

vi.mock("@/components/auth/login-form", () => ({
  LoginForm: (props: { locale: string; returnTo: string }) => {
    mocks.loginProps = props;
    return createElement("div");
  },
}));

vi.mock("@/components/auth/verify-email-actions", () => ({
  VerifyEmailActions: (props: {
    mode: string;
    initialEmail: string;
    returnTo: string;
    credits: number | null;
  }) => createElement("div", props),
}));

vi.mock("@/server/auth/guards", () => ({
  getSession: mocks.getSession,
}));

vi.mock("@/server/credits/service", () => ({
  grantWelcomeCreditsForVerifiedUser: mocks.grantWelcomeCreditsForVerifiedUser,
}));

import LoginPage from "@/app/[locale]/login/page";
import VerifyEmailPage from "@/app/[locale]/verify-email/page";

describe("localized auth pages", () => {
  beforeEach(() => {
    mocks.loginProps = null;
    mocks.getSession.mockReset();
    mocks.grantWelcomeCreditsForVerifiedUser.mockReset();
  });

  it("sanitizes login returnTo before rendering the form", async () => {
    const page = await LoginPage({
      params: Promise.resolve({ locale: "en" }),
      searchParams: Promise.resolve({ returnTo: "https://evil.example/account" }),
    });
    renderToStaticMarkup(page);

    expect(mocks.loginProps).toEqual({
      locale: "en",
      returnTo: "/en",
    });
  });

  it("never grants credits from a forged verified query without an authenticated verified session", async () => {
    mocks.getSession.mockResolvedValue(null);
    const page = await VerifyEmailPage({
      params: Promise.resolve({ locale: "en" }),
      searchParams: Promise.resolve({
        status: "verified",
        error: "INVALID_TOKEN",
        returnTo: "https://evil.example",
      }),
    });
    const html = renderToStaticMarkup(page);

    expect(mocks.grantWelcomeCreditsForVerifiedUser).not.toHaveBeenCalled();
    expect(html).toContain('mode="error"');
    expect(html).toContain('returnTo="/en"');
  });

  it("idempotently ensures credits only for an authenticated verified session", async () => {
    mocks.getSession.mockResolvedValue({
      user: {
        id: "user-1",
        email: "verified@example.com",
        emailVerified: true,
        disabledAt: null,
      },
      session: { createdAt: new Date() },
    });
    mocks.grantWelcomeCreditsForVerifiedUser.mockResolvedValue(30);

    const page = await VerifyEmailPage({
      params: Promise.resolve({ locale: "zh-CN" }),
      searchParams: Promise.resolve({ status: "verified", returnTo: "/zh-CN" }),
    });
    const html = renderToStaticMarkup(page);

    expect(mocks.grantWelcomeCreditsForVerifiedUser).toHaveBeenCalledWith("user-1");
    expect(html).toContain('mode="verified"');
    expect(html).toContain('credits="30"');
  });
});
