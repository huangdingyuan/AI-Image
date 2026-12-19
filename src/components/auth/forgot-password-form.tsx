"use client";

import { AlertCircle, LoaderCircle, MailCheck, Send } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import type { SupportedLocale } from "@/config/product";
import { getAppMessages } from "@/features/i18n/messages";
import { authClient } from "./auth-client";
import { authErrorMessage } from "./auth-errors";
import { AuthField } from "./auth-field";
import { AuthFrame } from "./auth-frame";
import { localizedPath } from "./auth-paths";

export function ForgotPasswordForm({ locale }: { locale: SupportedLocale }) {
  const copy = getAppMessages(locale);
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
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
      const result = await authClient.requestPasswordReset({
        email: normalizedEmail,
        redirectTo: localizedPath(locale, "/reset-password"),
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

  if (sent) {
    return (
      <AuthFrame
        title={copy.Auth.forgot.sentTitle}
        description={copy.Auth.forgot.sentBody}
        footer={
          <a
            href={localizedPath(locale, "/login")}
            className="text-foreground inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline"
          >
            {copy.Auth.forgot.back}
          </a>
        }
      >
        <div className="border-border flex items-start gap-3 border-y py-4">
          <MailCheck aria-hidden="true" size={20} className="text-accent mt-0.5 shrink-0" />
          <p className="text-muted text-sm leading-6">{copy.Auth.forgot.sentBody}</p>
        </div>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame
      title={copy.Auth.forgot.title}
      description={copy.Auth.forgot.description}
      footer={
        <a
          href={localizedPath(locale, "/login")}
          className="text-muted hover:text-foreground inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline"
        >
          {copy.Auth.forgot.back}
        </a>
      }
    >
      <form
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
        className="flex flex-col gap-4"
      >
        <AuthField
          id="forgot-email"
          type="email"
          label={copy.Auth.shared.emailLabel}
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
            <AlertCircle aria-hidden="true" size={16} className="mr-2 inline" />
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
            <Send aria-hidden="true" size={16} />
          )}
          {isPending ? copy.Auth.forgot.submitting : copy.Auth.forgot.submit}
        </button>
      </form>
    </AuthFrame>
  );
}
