"use client";

import { AlertCircle, CheckCircle2, Languages, LoaderCircle, Trash2 } from "lucide-react";
import { useState } from "react";
import type { SupportedLocale } from "@/config/product";
import { getAppMessages } from "@/features/i18n/messages";
import { SignOutButton } from "@/components/sign-out-button";
import { localizedPath } from "./auth-paths";

export type AccountSettingsProps = {
  locale: SupportedLocale;
  email: string;
  sessionFresh: boolean;
};

async function responseErrorCode(response: Response) {
  try {
    const body: unknown = await response.json();
    if (
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof (body as { error?: unknown }).error === "string"
    ) {
      return (body as { error: string }).error;
    }
  } catch {
    // Fall back to HTTP status handling.
  }
  if (response.status === 401) return "unauthorized";
  return "generic";
}

export function AccountSettings({ locale, email, sessionFresh }: AccountSettingsProps) {
  const copy = getAppMessages(locale);
  const [selectedLocale, setSelectedLocale] = useState<SupportedLocale>(locale);
  const [localePending, setLocalePending] = useState(false);
  const [localeStatus, setLocaleStatus] = useState<"idle" | "saved" | "error">("idle");
  const [localeError, setLocaleError] = useState<string | null>(null);
  const [confirmationEmail, setConfirmationEmail] = useState("");
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function saveLocale(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selectedLocale !== "zh-CN" && selectedLocale !== "en") {
      setLocaleError(copy.AccountPage.locale.invalid);
      setLocaleStatus("error");
      return;
    }
    setLocalePending(true);
    setLocaleStatus("idle");
    setLocaleError(null);
    try {
      const response = await fetch("/api/account", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ locale: selectedLocale }),
      });
      if (!response.ok) {
        setLocaleError(
          response.status === 401
            ? copy.WorksPage.errors.unauthorized
            : copy.AccountPage.locale.error,
        );
        setLocaleStatus("error");
        return;
      }
      setLocaleStatus("saved");
      window.setTimeout(() => {
        window.location.assign(localizedPath(selectedLocale, "/account"));
      }, 600);
    } catch {
      setLocaleError(copy.AccountPage.locale.error);
      setLocaleStatus("error");
    } finally {
      setLocalePending(false);
    }
  }

  async function deleteAccount(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDeleteError(null);
    if (confirmationEmail !== email) {
      setDeleteError(copy.AccountPage.delete.errors.confirmation_mismatch);
      return;
    }
    setDeletePending(true);
    try {
      const response = await fetch("/api/account", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirmationEmail }),
      });
      if (!response.ok) {
        const code = await responseErrorCode(response);
        setDeleteError(
          code === "confirmation_mismatch"
            ? copy.AccountPage.delete.errors.confirmation_mismatch
            : code === "recent_auth_required"
              ? copy.AccountPage.delete.errors.recent_auth_required
              : code === "unauthorized"
                ? copy.AccountPage.delete.errors.unauthorized
                : copy.AccountPage.delete.errors.generic,
        );
        return;
      }
      window.location.assign(localizedPath(locale, "/"));
    } catch {
      setDeleteError(copy.AccountPage.delete.errors.generic);
    } finally {
      setDeletePending(false);
    }
  }

  return (
    <div className="flex flex-col">
      <section className="border-border border-t py-7">
        <h2 className="text-lg font-semibold">{copy.AccountPage.locale.heading}</h2>
        <p className="text-muted mt-1 max-w-2xl text-sm leading-6">
          {copy.AccountPage.locale.description}
        </p>
        <form
          onSubmit={(event) => void saveLocale(event)}
          className="mt-4 flex max-w-xl flex-col gap-3 sm:flex-row sm:items-end"
        >
          <div className="min-w-0 flex-1">
            <label htmlFor="account-locale" className="text-sm font-medium">
              {copy.AccountPage.locale.label}
            </label>
            <select
              id="account-locale"
              value={selectedLocale}
              disabled={localePending}
              onChange={(event) => setSelectedLocale(event.target.value as SupportedLocale)}
              className="border-border bg-surface focus:border-accent mt-2 min-h-11 w-full rounded-md border px-3 text-sm outline-none"
            >
              <option value="zh-CN">{copy.AccountPage.locale.chinese}</option>
              <option value="en">{copy.AccountPage.locale.english}</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={localePending}
            className="bg-foreground hover:bg-accent inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold text-white transition-colors disabled:cursor-wait disabled:opacity-60"
          >
            {localePending ? (
              <LoaderCircle aria-hidden="true" size={16} className="motion-safe:animate-spin" />
            ) : (
              <Languages aria-hidden="true" size={16} />
            )}
            {localePending ? copy.AccountPage.locale.saving : copy.AccountPage.locale.save}
          </button>
        </form>
        <div aria-live="polite" className="mt-2 min-h-5 text-sm">
          {localeStatus === "saved" ? (
            <p className="inline-flex items-center gap-2">
              <CheckCircle2 aria-hidden="true" size={15} className="text-accent" />
              {copy.AccountPage.locale.saved}
            </p>
          ) : localeStatus === "error" && localeError ? (
            <p role="alert" className="text-accent">
              {localeError}
            </p>
          ) : null}
        </div>
      </section>

      <section className="border-border border-t py-7">
        <h2 className="text-lg font-semibold">{copy.AccountPage.delete.heading}</h2>
        <p className="text-muted mt-1 max-w-2xl text-sm leading-6">
          {copy.AccountPage.delete.description}
        </p>

        {!sessionFresh ? (
          <div className="border-accent mt-4 max-w-2xl rounded-md border-l-2 px-3 py-3">
            <p className="font-medium">{copy.AccountPage.delete.staleTitle}</p>
            <p className="text-muted mt-1 text-sm leading-6">{copy.AccountPage.delete.staleBody}</p>
            <div className="mt-2">
              <SignOutButton label={getAppMessages(locale).Navigation.signOut} />
            </div>
          </div>
        ) : (
          <>
            <p className="text-muted mt-3 max-w-2xl text-xs leading-5">
              {copy.AccountPage.delete.recentHint}
            </p>
            <form
              onSubmit={(event) => void deleteAccount(event)}
              noValidate
              className="mt-4 flex max-w-2xl flex-col gap-3"
            >
              <div>
                <label htmlFor="delete-confirmation-email" className="text-sm font-medium">
                  {copy.AccountPage.delete.confirmationLabel}
                </label>
                <p id="delete-confirmation-help" className="text-muted mt-1 text-xs leading-5">
                  {copy.AccountPage.delete.confirmationHelp.replace("{email}", email)}
                </p>
                <input
                  id="delete-confirmation-email"
                  type="email"
                  autoComplete="email"
                  value={confirmationEmail}
                  onChange={(event) => setConfirmationEmail(event.target.value)}
                  aria-describedby="delete-confirmation-help"
                  disabled={deletePending}
                  className="border-border bg-surface focus:border-accent mt-2 min-h-11 w-full rounded-md border px-3 text-sm outline-none"
                />
              </div>
              {deleteError ? (
                <p role="alert" className="text-accent flex items-start gap-2 text-sm">
                  <AlertCircle aria-hidden="true" size={16} className="mt-0.5 shrink-0" />
                  {deleteError}
                </p>
              ) : null}
              <button
                type="submit"
                disabled={deletePending}
                className="border-accent text-accent hover:bg-accent inline-flex min-h-11 w-fit items-center justify-center gap-2 rounded-md border px-4 text-sm font-semibold transition-colors hover:text-white disabled:cursor-wait disabled:opacity-60"
              >
                {deletePending ? (
                  <LoaderCircle aria-hidden="true" size={16} className="motion-safe:animate-spin" />
                ) : (
                  <Trash2 aria-hidden="true" size={16} />
                )}
                {deletePending ? copy.AccountPage.delete.deleting : copy.AccountPage.delete.button}
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
