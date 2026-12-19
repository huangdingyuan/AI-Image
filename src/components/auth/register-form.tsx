"use client";

import { AlertCircle, LoaderCircle, MailCheck, UserPlus } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import type { SupportedLocale } from "@/config/product";
import { getAppMessages } from "@/features/i18n/messages";
import { authClient } from "./auth-client";
import { authErrorMessage } from "./auth-errors";
import { AuthField } from "./auth-field";
import { AuthFrame } from "./auth-frame";
import { localizedPath, verificationCallbackPath } from "./auth-paths";

export type RegisterFormProps = {
  locale: SupportedLocale;
  returnTo: string;
};

export function RegisterForm({ locale, returnTo }: RegisterFormProps) {
  const copy = getAppMessages(locale);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    email?: string;
    password?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [checkEmail, setCheckEmail] = useState<string | null>(null);
  const [resendState, setResendState] = useState<"idle" | "pending" | "sent">("idle");

  async function sendVerification(targetEmail: string) {
    return authClient.sendVerificationEmail({
      email: targetEmail,
      callbackURL: verificationCallbackPath(locale, returnTo),
    });
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedName = name.trim();
    const normalizedEmail = email.trim();
    const nextErrors: { name?: string; email?: string; password?: string } = {};
    if (!normalizedName) nextErrors.name = copy.Auth.shared.validationName;
    if (!z.email().safeParse(normalizedEmail).success) {
      nextErrors.email = copy.Auth.shared.validationEmail;
    }
    if (password.length < 8) {
      nextErrors.password = copy.Auth.shared.validationPasswordMin;
    } else if (password.length > 128) {
      nextErrors.password = copy.Auth.shared.validationPasswordMax;
    }
    setFieldErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length > 0) return;

    setIsPending(true);
    try {
      const result = await authClient.signUp.email({
        name: normalizedName,
        email: normalizedEmail,
        password,
        locale,
        callbackURL: verificationCallbackPath(locale, returnTo),
      });
      if (result.error) {
        setFormError(authErrorMessage(result.error, copy));
        return;
      }
      setCheckEmail(normalizedEmail);
      setResendState("idle");
    } catch (error) {
      setFormError(authErrorMessage(error, copy));
    } finally {
      setIsPending(false);
    }
  }

  async function handleResend() {
    if (!checkEmail || resendState === "pending") return;
    setResendState("pending");
    setFormError(null);
    try {
      const result = await sendVerification(checkEmail);
      if (result.error) {
        setFormError(authErrorMessage(result.error, copy));
        setResendState("idle");
        return;
      }
      setResendState("sent");
    } catch (error) {
      setFormError(authErrorMessage(error, copy));
      setResendState("idle");
    }
  }

  if (checkEmail) {
    return (
      <AuthFrame
        title={copy.Auth.register.checkTitle}
        description={copy.Auth.register.checkBody.replace("{email}", checkEmail)}
        footer={
          <a
            href={localizedPath(locale, "/login")}
            className="text-foreground inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline"
          >
            {copy.Auth.register.signIn}
          </a>
        }
      >
        <div className="flex flex-col gap-4">
          <div className="border-border flex items-start gap-3 border-y py-4">
            <MailCheck aria-hidden="true" size={20} className="text-accent mt-0.5 shrink-0" />
            <p className="text-muted text-sm leading-6">{copy.Auth.register.checkHint}</p>
          </div>
          {formError ? (
            <p role="alert" className="text-accent text-sm">
              {formError}
            </p>
          ) : null}
          <button
            type="button"
            disabled={resendState === "pending"}
            onClick={() => void handleResend()}
            className="border-border hover:bg-canvas inline-flex min-h-11 items-center justify-center gap-2 rounded-md border px-4 text-sm font-medium transition-colors disabled:cursor-wait disabled:opacity-60"
          >
            {resendState === "pending" ? (
              <LoaderCircle aria-hidden="true" size={16} className="motion-safe:animate-spin" />
            ) : (
              <MailCheck aria-hidden="true" size={16} />
            )}
            {resendState === "pending"
              ? copy.Auth.register.resending
              : resendState === "sent"
                ? copy.Auth.register.resent
                : copy.Auth.register.resend}
          </button>
        </div>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame
      title={copy.Auth.register.title}
      description={copy.Auth.register.description}
      footer={
        <span className="text-muted">
          {copy.Auth.register.haveAccount}{" "}
          <a
            href={`${localizedPath(locale, "/login")}?returnTo=${encodeURIComponent(returnTo)}`}
            className="text-foreground inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline"
          >
            {copy.Auth.register.signIn}
          </a>
        </span>
      }
    >
      <form
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
        className="flex flex-col gap-4"
      >
        <AuthField
          id="register-name"
          label={copy.Auth.shared.nameLabel}
          placeholder={copy.Auth.shared.namePlaceholder}
          autoComplete="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={fieldErrors.name}
          disabled={isPending}
          required
        />
        <AuthField
          id="register-email"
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
          id="register-password"
          type="password"
          label={copy.Auth.shared.passwordLabel}
          placeholder={copy.Auth.shared.passwordPlaceholder}
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          error={fieldErrors.password}
          disabled={isPending}
          required
        />
        {formError ? (
          <p
            role="alert"
            className="border-accent bg-surface rounded-md border-l-2 px-3 py-2 text-sm leading-5"
          >
            <AlertCircle aria-hidden="true" size={16} className="text-accent mr-2 inline" />
            {formError}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={isPending}
          className="bg-foreground hover:bg-accent inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold text-white transition-colors disabled:cursor-wait disabled:opacity-60"
        >
          {isPending ? (
            <LoaderCircle aria-hidden="true" size={16} className="motion-safe:animate-spin" />
          ) : (
            <UserPlus aria-hidden="true" size={16} />
          )}
          {isPending ? copy.Auth.register.submitting : copy.Auth.register.submit}
        </button>
      </form>
    </AuthFrame>
  );
}
