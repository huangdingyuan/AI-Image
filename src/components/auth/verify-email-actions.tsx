"use client";

import { AlertCircle, CheckCircle2, LoaderCircle, MailCheck } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import type { SupportedLocale } from "@/config/product";
import { getAppMessages } from "@/features/i18n/messages";
import { authClient } from "./auth-client";
import { authErrorMessage } from "./auth-errors";
import { AuthField } from "./auth-field";
import { AuthFrame } from "./auth-frame";
import { localizedPath, verificationCallbackPath } from "./auth-paths";

export type VerifyEmailActionsProps = {
  locale: SupportedLocale;
  mode: "verified" | "pending" | "error";
  initialEmail: string;
  returnTo: string;
  credits: number | null;
};

export function VerifyEmailActions({
  locale,
  mode,
  initialEmail,
  returnTo,
  credits,
}: VerifyEmailActionsProps) {
  const copy = getAppMessages(locale);
  const [email, setEmail] = useState(initialEmail);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleResend(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedEmail = email.trim();
    if (!z.email().safeParse(normalizedEmail).success) {
      setEmailError(copy.Auth.shared.validationEmail);
      return;
    }
    setEmailError(null);
    setFormError(null);
    setIsPending(true);
    try {
      const result = await authClient.sendVerificationEmail({
        email: normalizedEmail,
        callbackURL: verificationCallbackPath(locale, returnTo),
      });
      if (result.error) {
        setFormError(authErrorMessage(result.error, copy));
        return;
      }
      setSent(true);
    } catch (error) {
      setFormError(authErrorMessage(error, copy));
    } finally {
      setIsPending(false);
    }
  }

  if (mode === "verified") {
    return (
      <AuthFrame
        title={copy.Auth.verify.verifiedTitle}
        description={copy.Auth.verify.verifiedBody}
        footer={
          <a
            href={returnTo}
            className="bg-foreground hover:bg-accent inline-flex min-h-11 w-full items-center justify-center rounded-md px-4 text-sm font-semibold text-white transition-colors"
          >
            {copy.Auth.verify.continue}
          </a>
        }
      >
        <div className="border-border flex flex-col gap-3 border-y py-5">
          <p className="inline-flex items-center gap-2 text-sm font-medium">
            <CheckCircle2 aria-hidden="true" size={18} className="text-accent" />
            {copy.Auth.verify.verifiedTitle}
          </p>
          {credits !== null ? (
            <p className="text-muted text-sm">
              {copy.Auth.verify.credits.replace("{credits}", String(credits))}
            </p>
          ) : null}
        </div>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame
      title={mode === "error" ? copy.Auth.verify.errorTitle : copy.Auth.verify.unverifiedTitle}
      description={mode === "error" ? copy.Auth.verify.errorBody : copy.Auth.verify.unverifiedBody}
      footer={
        <a
          href={localizedPath(locale, "/login")}
          className="text-muted hover:text-foreground inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline"
        >
          {copy.Auth.forgot.back}
        </a>
      }
    >
      {mode === "error" ? (
        <p className="border-accent mb-5 flex items-start gap-2 rounded-md border-l-2 px-3 py-2 text-sm">
          <AlertCircle aria-hidden="true" size={16} className="text-accent mt-0.5 shrink-0" />
          {copy.Auth.verify.errorBody}
        </p>
      ) : null}
      <form
        onSubmit={(event) => void handleResend(event)}
        noValidate
        className="flex flex-col gap-4"
      >
        <h2 className="text-sm font-semibold">{copy.Auth.verify.resendHeading}</h2>
        <AuthField
          id="verify-email"
          type="email"
          label={copy.Auth.verify.resendLabel}
          placeholder={copy.Auth.shared.emailPlaceholder}
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={emailError}
          disabled={isPending}
          required
        />
        {formError ? (
          <p role="alert" className="text-accent text-sm">
            {formError}
          </p>
        ) : null}
        {sent ? (
          <p role="status" className="text-muted text-sm leading-5">
            {copy.Auth.verify.resent}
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
            <MailCheck aria-hidden="true" size={16} />
          )}
          {isPending ? copy.Auth.verify.resending : copy.Auth.verify.resendButton}
        </button>
      </form>
    </AuthFrame>
  );
}
