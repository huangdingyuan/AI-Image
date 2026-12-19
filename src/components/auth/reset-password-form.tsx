"use client";

import { AlertCircle, CheckCircle2, KeyRound, LoaderCircle } from "lucide-react";
import { useState } from "react";
import type { SupportedLocale } from "@/config/product";
import { getAppMessages } from "@/features/i18n/messages";
import { authClient } from "./auth-client";
import { authErrorMessage } from "./auth-errors";
import { AuthField } from "./auth-field";
import { AuthFrame } from "./auth-frame";
import { localizedPath } from "./auth-paths";

export type ResetPasswordFormProps = {
  locale: SupportedLocale;
  token: string | null;
  invalidLink: boolean;
};

export function ResetPasswordForm({ locale, token, invalidLink }: ResetPasswordFormProps) {
  const copy = getAppMessages(locale);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    password?: string;
    confirmation?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [success, setSuccess] = useState(false);
  const activeToken = token && !invalidLink ? token : null;

  if (!activeToken) {
    return (
      <AuthFrame
        title={copy.Auth.reset.title}
        description={copy.Auth.reset.missingToken}
        footer={
          <a
            href={localizedPath(locale, "/forgot-password")}
            className="text-foreground inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline"
          >
            {copy.Auth.reset.requestNew}
          </a>
        }
      >
        <p className="border-accent flex items-start gap-2 rounded-md border-l-2 px-3 py-2 text-sm">
          <AlertCircle aria-hidden="true" size={16} className="text-accent mt-0.5 shrink-0" />
          {copy.Auth.reset.missingToken}
        </p>
      </AuthFrame>
    );
  }

  if (success) {
    return (
      <AuthFrame
        title={copy.Auth.reset.successTitle}
        description={copy.Auth.reset.successBody}
        footer={
          <a
            href={localizedPath(locale, "/login")}
            className="bg-foreground hover:bg-accent inline-flex min-h-11 w-full items-center justify-center rounded-md px-4 text-sm font-semibold text-white transition-colors"
          >
            {copy.Auth.reset.signIn}
          </a>
        }
      >
        <p className="border-border flex items-center gap-2 border-y py-4 text-sm font-medium">
          <CheckCircle2 aria-hidden="true" size={18} className="text-accent" />
          {copy.Auth.reset.successTitle}
        </p>
      </AuthFrame>
    );
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeToken) return;
    const nextErrors: { password?: string; confirmation?: string } = {};
    if (password.length < 8) {
      nextErrors.password = copy.Auth.shared.validationPasswordMin;
    } else if (password.length > 128) {
      nextErrors.password = copy.Auth.shared.validationPasswordMax;
    }
    if (confirmation !== password) {
      nextErrors.confirmation = copy.Auth.shared.validationPasswordMatch;
    }
    setFieldErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length > 0) return;

    setIsPending(true);
    try {
      const result = await authClient.resetPassword({ newPassword: password, token: activeToken });
      if (result.error) {
        setFormError(authErrorMessage(result.error, copy));
        return;
      }
      setSuccess(true);
    } catch (error) {
      setFormError(authErrorMessage(error, copy));
    } finally {
      setIsPending(false);
    }
  }

  return (
    <AuthFrame title={copy.Auth.reset.title} description={copy.Auth.reset.description}>
      <form
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
        className="flex flex-col gap-4"
      >
        <AuthField
          id="reset-password"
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
        <AuthField
          id="reset-password-confirm"
          type="password"
          label={copy.Auth.shared.confirmPasswordLabel}
          placeholder={copy.Auth.shared.confirmPasswordPlaceholder}
          autoComplete="new-password"
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          error={fieldErrors.confirmation}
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
            <KeyRound aria-hidden="true" size={16} />
          )}
          {isPending ? copy.Auth.reset.submitting : copy.Auth.reset.submit}
        </button>
      </form>
    </AuthFrame>
  );
}
