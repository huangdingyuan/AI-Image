"use client";

import { AlertCircle, LoaderCircle, LogIn } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import type { SupportedLocale } from "@/config/product";
import { getAppMessages } from "@/features/i18n/messages";
import { authClient } from "./auth-client";
import { authErrorKey, type AuthErrorKey } from "./auth-errors";
import { AuthField } from "./auth-field";
import { AuthFrame } from "./auth-frame";
import { localizedPath, verificationCallbackPath, verificationPagePath } from "./auth-paths";

export type LoginFormProps = {
  locale: SupportedLocale;
  returnTo: string;
};

export function LoginForm({ locale, returnTo }: LoginFormProps) {
  const copy = getAppMessages(locale);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [errorKey, setErrorKey] = useState<AuthErrorKey | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: { email?: string; password?: string } = {};
    const normalizedEmail = email.trim();
    if (!z.email().safeParse(normalizedEmail).success) {
      nextErrors.email = copy.Auth.shared.validationEmail;
    }
    if (!password) {
      nextErrors.password = copy.Auth.shared.validationPasswordMin;
    }
    setFieldErrors(nextErrors);
    setErrorKey(null);
    if (Object.keys(nextErrors).length > 0) return;

    setIsPending(true);
    try {
      const result = await authClient.signIn.email({
        email: normalizedEmail,
        password,
        rememberMe: true,
        callbackURL: verificationCallbackPath(locale, returnTo),
      });
      if (result.error) {
        setErrorKey(authErrorKey(result.error));
        return;
      }
      window.location.assign(returnTo);
    } catch (error) {
      setErrorKey(authErrorKey(error));
    } finally {
      setIsPending(false);
    }
  }

  const formError = errorKey ? copy.Auth.shared.errors[errorKey] : null;

  return (
    <AuthFrame
      title={copy.Auth.login.title}
      description={copy.Auth.login.description}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <a
            href={localizedPath(locale, "/forgot-password")}
            className="text-muted hover:text-foreground inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline"
          >
            {copy.Auth.login.forgot}
          </a>
          <span className="text-muted">
            {copy.Auth.login.noAccount}{" "}
            <a
              href={`${localizedPath(locale, "/register")}?returnTo=${encodeURIComponent(returnTo)}`}
              className="text-foreground inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline"
            >
              {copy.Auth.login.register}
            </a>
          </span>
        </div>
      }
    >
      <form
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
        className="flex flex-col gap-4"
      >
        <AuthField
          id="login-email"
          type="email"
          label={copy.Auth.shared.emailLabel}
          placeholder={copy.Auth.shared.emailPlaceholder}
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={fieldErrors.email}
          disabled={isPending}
          required
        />
        <AuthField
          id="login-password"
          type="password"
          label={copy.Auth.shared.passwordLabel}
          placeholder={copy.Auth.shared.passwordPlaceholder}
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={fieldErrors.password}
          disabled={isPending}
          required
        />
        {formError ? (
          <div
            role="alert"
            className="border-accent bg-surface rounded-md border-l-2 px-3 py-2 text-sm leading-5"
          >
            <p className="flex items-start gap-2">
              <AlertCircle aria-hidden="true" size={16} className="text-accent mt-0.5 shrink-0" />
              <span>{formError}</span>
            </p>
            {errorKey === "email_not_verified" ? (
              <a
                href={verificationPagePath(locale, { email: email.trim(), returnTo })}
                className="mt-2 inline-flex min-h-11 items-center font-medium underline underline-offset-4"
              >
                {copy.Auth.login.resend}
              </a>
            ) : null}
          </div>
        ) : null}
        <button
          type="submit"
          disabled={isPending}
          className="bg-foreground hover:bg-accent inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold text-white transition-colors disabled:cursor-wait disabled:opacity-60"
        >
          {isPending ? (
            <LoaderCircle aria-hidden="true" size={16} className="motion-safe:animate-spin" />
          ) : (
            <LogIn aria-hidden="true" size={16} />
          )}
          {isPending ? copy.Auth.login.submitting : copy.Auth.login.submit}
        </button>
      </form>
    </AuthFrame>
  );
}
