import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoginForm } from "@/components/auth/login-form";
import { RegisterForm } from "@/components/auth/register-form";
import { VerifyEmailActions } from "@/components/auth/verify-email-actions";
import { getAppMessages } from "@/features/i18n/messages";

const authMocks = vi.hoisted(() => ({
  signInEmail: vi.fn(),
  sendVerificationEmail: vi.fn(),
  signUpEmail: vi.fn(),
}));

vi.mock("@/components/auth/auth-client", () => ({
  authClient: {
    signIn: { email: authMocks.signInEmail },
    sendVerificationEmail: authMocks.sendVerificationEmail,
    signUp: { email: authMocks.signUpEmail },
  },
}));

const cases = [
  {
    locale: "en" as const,
    returnTo: "/en/works?status=completed",
  },
  {
    locale: "zh-CN" as const,
    returnTo: "/zh-CN/account?tab=credits",
  },
];

function expectVerificationCallback(
  callbackURL: string,
  locale: (typeof cases)[number]["locale"],
  returnTo: string,
) {
  const parsed = new URL(callbackURL, "http://internal");
  expect(parsed.pathname).toBe(`/${locale}/verify-email`);
  expect(parsed.searchParams.get("status")).toBe("verified");
  expect(parsed.searchParams.get("returnTo")).toBe(returnTo);
}

describe("auth returnTo preservation", () => {
  beforeEach(() => {
    authMocks.signInEmail.mockReset();
    authMocks.sendVerificationEmail.mockReset();
    authMocks.signUpEmail.mockReset();
  });

  afterEach(cleanup);

  it.each(cases)(
    "passes returnTo from login into the automatic unverified email callback and resend link in $locale",
    async ({ locale, returnTo }) => {
      const copy = getAppMessages(locale);
      authMocks.signInEmail.mockResolvedValue({
        error: { code: "EMAIL_NOT_VERIFIED" },
      });
      render(<LoginForm locale={locale} returnTo={returnTo} />);

      fireEvent.change(screen.getByLabelText(copy.Auth.shared.emailLabel), {
        target: { value: "pending@example.com" },
      });
      fireEvent.change(screen.getByLabelText(copy.Auth.shared.passwordLabel), {
        target: { value: "correct-horse-battery" },
      });
      fireEvent.click(screen.getByRole("button", { name: copy.Auth.login.submit }));

      await waitFor(() => expect(authMocks.signInEmail).toHaveBeenCalledTimes(1));
      expectVerificationCallback(
        authMocks.signInEmail.mock.calls[0]![0].callbackURL,
        locale,
        returnTo,
      );

      const resendLink = await screen.findByRole("link", {
        name: copy.Auth.login.resend,
      });
      const verificationPage = new URL(resendLink.getAttribute("href")!, "http://internal");
      expect(verificationPage.pathname).toBe(`/${locale}/verify-email`);
      expect(verificationPage.searchParams.get("returnTo")).toBe(returnTo);
    },
  );

  it.each(cases)(
    "preserves returnTo across verification resend, login, and continue in $locale",
    async ({ locale, returnTo }) => {
      const copy = getAppMessages(locale);
      authMocks.sendVerificationEmail.mockResolvedValue({ error: null });
      render(
        <VerifyEmailActions
          locale={locale}
          mode="pending"
          initialEmail="pending@example.com"
          returnTo={returnTo}
          credits={null}
        />,
      );

      const loginLink = screen.getByRole("link", { name: copy.Auth.forgot.back });
      const loginUrl = new URL(loginLink.getAttribute("href")!, "http://internal");
      expect(loginUrl.pathname).toBe(`/${locale}/login`);
      expect(loginUrl.searchParams.get("returnTo")).toBe(returnTo);

      fireEvent.click(screen.getByRole("button", { name: copy.Auth.verify.resendButton }));
      await waitFor(() => expect(authMocks.sendVerificationEmail).toHaveBeenCalledTimes(1));
      expectVerificationCallback(
        authMocks.sendVerificationEmail.mock.calls[0]![0].callbackURL,
        locale,
        returnTo,
      );

      cleanup();
      render(
        <VerifyEmailActions
          locale={locale}
          mode="verified"
          initialEmail="pending@example.com"
          returnTo={returnTo}
          credits={27}
        />,
      );
      expect(
        screen.getByText(copy.Auth.verify.credits.replace("{credits}", "27")),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: copy.Auth.verify.continue })).toHaveAttribute(
        "href",
        returnTo,
      );
    },
  );

  it.each(cases)(
    "preserves returnTo in registration resend and check-inbox login links in $locale",
    async ({ locale, returnTo }) => {
      const copy = getAppMessages(locale);
      authMocks.signUpEmail.mockResolvedValue({ error: null });
      authMocks.sendVerificationEmail.mockResolvedValue({ error: null });
      render(<RegisterForm locale={locale} returnTo={returnTo} />);

      fireEvent.change(screen.getByLabelText(copy.Auth.shared.nameLabel), {
        target: { value: "Pending User" },
      });
      fireEvent.change(screen.getByLabelText(copy.Auth.shared.emailLabel), {
        target: { value: "pending@example.com" },
      });
      fireEvent.change(screen.getByLabelText(copy.Auth.shared.passwordLabel), {
        target: { value: "correct-horse-battery" },
      });
      fireEvent.click(screen.getByRole("button", { name: copy.Auth.register.submit }));

      await screen.findByText(copy.Auth.register.checkTitle);
      expectVerificationCallback(
        authMocks.signUpEmail.mock.calls[0]![0].callbackURL,
        locale,
        returnTo,
      );
      const loginLink = screen.getByRole("link", { name: copy.Auth.register.signIn });
      const loginUrl = new URL(loginLink.getAttribute("href")!, "http://internal");
      expect(loginUrl.searchParams.get("returnTo")).toBe(returnTo);

      fireEvent.click(screen.getByRole("button", { name: copy.Auth.register.resend }));
      await waitFor(() => expect(authMocks.sendVerificationEmail).toHaveBeenCalledTimes(1));
      expectVerificationCallback(
        authMocks.sendVerificationEmail.mock.calls[0]![0].callbackURL,
        locale,
        returnTo,
      );
    },
  );
});
