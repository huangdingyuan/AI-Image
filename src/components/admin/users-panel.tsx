"use client";

import { AlertCircle, CircleDollarSign, LoaderCircle, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { SupportedLocale } from "@/config/product";
import {
  adminErrorMessage,
  createAdminIdempotencyKey,
  formatAdminDate,
  responseErrorCode,
} from "@/features/admin/client";
import type { AdminNotice, AdminUser, AdminUsersResponse } from "@/features/admin/types";
import { getAppMessages } from "@/features/i18n/messages";
import { AdminDialog } from "./admin-dialog";

type UsersPanelProps = {
  locale: SupportedLocale;
  onNotice: (notice: AdminNotice | null) => void;
};

function canonicalCreditCommand(targetId: string, amount: number, reason: string) {
  return JSON.stringify(["credit.adjust", targetId, amount, reason]);
}

export function UsersPanel({ locale, onNotice }: UsersPanelProps) {
  const copy = getAppMessages(locale);
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [reloadToken, setReloadToken] = useState(0);
  const [data, setData] = useState<AdminUsersResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [creditTarget, setCreditTarget] = useState<AdminUser | null>(null);
  const [amountInput, setAmountInput] = useState("");
  const [reasonInput, setReasonInput] = useState("");
  const commandKeysRef = useRef(new Map<string, string>());
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      setIsLoading(true);
      setLoadError(null);
      const params = new URLSearchParams({ page: String(page) });
      if (query) params.set("query", query);
      try {
        const response = await fetch(`/api/admin/users?${params.toString()}`, {
          headers: { accept: "application/json" },
        });
        if (!response.ok) {
          const code = await responseErrorCode(response);
          if (active) setLoadError(adminErrorMessage(code, copy.AdminPage.errors));
          return;
        }
        const payload = (await response.json()) as AdminUsersResponse;
        if (active) setData(payload);
      } catch {
        if (active) setLoadError(copy.AdminPage.errors.network);
      } finally {
        if (active) setIsLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [copy.AdminPage.errors, page, query, reloadToken]);

  function submitSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextQuery = queryInput.trim();
    if (nextQuery === query && page === 1) {
      setReloadToken((value) => value + 1);
      return;
    }
    setPage(1);
    setQuery(nextQuery);
  }

  function openCreditDialog(user: AdminUser) {
    commandKeysRef.current.clear();
    setCreditTarget(user);
    setAmountInput("");
    setReasonInput("");
    setFormError(null);
  }

  function closeCreditDialog() {
    if (isSubmitting) return;
    setCreditTarget(null);
    setFormError(null);
  }

  async function submitAdjustment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!creditTarget) return;
    const amount = Number(amountInput);
    const reason = reasonInput.trim();
    if (amountInput.trim() === "" || !Number.isInteger(amount) || amount < -1000 || amount > 1000) {
      setFormError(copy.AdminPage.users.amountError);
      return;
    }
    if (reason.length < 3) {
      setFormError(copy.AdminPage.users.reasonError);
      return;
    }
    const command = canonicalCreditCommand(creditTarget.id, amount, reason);
    let idempotencyKey = commandKeysRef.current.get(command);
    if (!idempotencyKey) {
      idempotencyKey = createAdminIdempotencyKey();
      commandKeysRef.current.set(command, idempotencyKey);
    }

    setIsSubmitting(true);
    setFormError(null);
    try {
      const response = await fetch(`/api/admin/users/${creditTarget.id}/credits`, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
        },
        body: JSON.stringify({ amount, reason, idempotencyKey }),
      });
      if (!response.ok) {
        const code = await responseErrorCode(response);
        setFormError(adminErrorMessage(code, copy.AdminPage.errors));
        return;
      }
      const result = (await response.json()) as { balance: number };
      setCreditTarget(null);
      onNotice({
        kind: "success",
        message: copy.AdminPage.users.success.replace("{balance}", String(result.balance)),
      });
      setReloadToken((value) => value + 1);
    } catch {
      setFormError(copy.AdminPage.errors.network);
    } finally {
      setIsSubmitting(false);
    }
  }

  const users = data?.users ?? [];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <form onSubmit={submitSearch} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1 sm:max-w-md">
          <label htmlFor="admin-user-search" className="text-sm font-medium">
            {copy.AdminPage.users.searchLabel}
          </label>
          <input
            id="admin-user-search"
            type="search"
            value={queryInput}
            onChange={(event) => setQueryInput(event.target.value)}
            placeholder={copy.AdminPage.users.searchPlaceholder}
            maxLength={100}
            className="border-border bg-surface focus:border-accent mt-2 min-h-11 w-full rounded-md border px-3 text-sm outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={isLoading}
          className="border-border bg-surface hover:bg-canvas inline-flex min-h-11 items-center justify-center gap-2 rounded-md border px-4 text-sm font-medium transition-colors disabled:opacity-60"
        >
          <Search aria-hidden="true" size={16} />
          <span>{copy.AdminPage.actions.search}</span>
        </button>
      </form>

      {isLoading && !data ? (
        <div className="text-muted flex min-h-48 items-center justify-center gap-2 text-sm">
          <LoaderCircle aria-hidden="true" size={18} className="motion-safe:animate-spin" />
          <span>{copy.AdminPage.loading}</span>
        </div>
      ) : loadError && users.length === 0 ? (
        <div className="border-border flex min-h-48 flex-col items-center justify-center gap-3 border-y py-8 text-center">
          <AlertCircle aria-hidden="true" size={22} className="text-accent" />
          <p role="alert" className="text-sm">
            {loadError}
          </p>
          <button
            type="button"
            onClick={() => setReloadToken((value) => value + 1)}
            className="border-border bg-surface hover:bg-canvas inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium"
          >
            {copy.Common.retry}
          </button>
        </div>
      ) : users.length === 0 ? (
        <div className="border-border flex min-h-48 flex-col items-center justify-center gap-2 border-y py-8 text-center">
          <p className="font-medium">{copy.AdminPage.emptyTitle}</p>
          <p className="text-muted text-sm">{copy.AdminPage.emptyBody}</p>
        </div>
      ) : (
        <div className="border-border overflow-x-auto border-y" aria-busy={isLoading}>
          <table className="w-full min-w-[820px] border-collapse text-left text-sm">
            <thead>
              <tr className="text-muted border-border border-b text-xs">
                <th scope="col" className="py-3 pr-4 font-medium">
                  {copy.AdminPage.users.columns.user}
                </th>
                <th scope="col" className="py-3 pr-4 font-medium">
                  {copy.AdminPage.users.columns.locale}
                </th>
                <th scope="col" className="py-3 pr-4 font-medium">
                  {copy.AdminPage.users.columns.status}
                </th>
                <th scope="col" className="py-3 pr-4 text-right font-medium">
                  {copy.AdminPage.users.columns.balance}
                </th>
                <th scope="col" className="py-3 pr-4 font-medium">
                  {copy.AdminPage.users.columns.created}
                </th>
                <th scope="col" className="py-3 text-right font-medium">
                  {copy.AdminPage.users.columns.actions}
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id} className="border-border border-b last:border-b-0">
                  <td className="max-w-[280px] py-3 pr-4">
                    <p className="truncate font-medium" title={user.name}>
                      {user.name}
                    </p>
                    <p className="text-muted mt-0.5 text-xs break-all" title={user.email}>
                      {user.email}
                    </p>
                    <p className="text-muted mt-0.5 truncate text-[11px]" title={user.id}>
                      {user.id}
                    </p>
                  </td>
                  <td className="text-muted py-3 pr-4 text-xs">{user.locale}</td>
                  <td className="py-3 pr-4 text-xs">
                    <p>
                      {user.emailVerified
                        ? copy.AdminPage.users.verified
                        : copy.AdminPage.users.pending}
                    </p>
                    <p className="text-muted mt-1">
                      {user.disabledAt
                        ? copy.AdminPage.users.disabled
                        : copy.AdminPage.users.active}
                    </p>
                  </td>
                  <td className="py-3 pr-4 text-right font-medium tabular-nums">
                    {copy.AdminPage.users.credits.replace("{credits}", String(user.balance))}
                  </td>
                  <td className="text-muted py-3 pr-4 text-xs">
                    {formatAdminDate(user.createdAt, locale)}
                  </td>
                  <td className="py-3 text-right">
                    <button
                      type="button"
                      onClick={() => openCreditDialog(user)}
                      className="border-border bg-surface hover:bg-canvas inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors"
                    >
                      <CircleDollarSign aria-hidden="true" size={15} />
                      <span>{copy.AdminPage.users.adjust}</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {loadError && users.length > 0 ? (
        <p role="alert" className="text-accent text-sm">
          {loadError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-muted text-xs">
          {copy.AdminPage.page.replace("{page}", String(data?.page ?? page))}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isLoading || page <= 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
            className="border-border bg-surface hover:bg-canvas inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium disabled:opacity-45"
          >
            {copy.AdminPage.actions.previous}
          </button>
          <button
            type="button"
            disabled={isLoading || !data?.hasMore}
            onClick={() => setPage((value) => value + 1)}
            className="border-border bg-surface hover:bg-canvas inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium disabled:opacity-45"
          >
            {copy.AdminPage.actions.next}
          </button>
        </div>
      </div>

      {creditTarget ? (
        <AdminDialog
          titleId="credit-adjustment-title"
          descriptionId="credit-adjustment-description"
          onClose={closeCreditDialog}
          closeLabel={copy.AdminPage.actions.close}
          pending={isSubmitting}
        >
          <form noValidate onSubmit={(event) => void submitAdjustment(event)}>
            <h2 id="credit-adjustment-title" className="text-lg font-semibold">
              {copy.AdminPage.users.adjust}
            </h2>
            <p id="credit-adjustment-description" className="text-muted mt-1 text-sm leading-6">
              {copy.AdminPage.users.dialogDescription.replace("{email}", creditTarget.email)}
            </p>
            <div className="mt-5">
              <label htmlFor="credit-adjustment-amount" className="text-sm font-medium">
                {copy.AdminPage.users.amount}
              </label>
              <p id="credit-adjustment-amount-help" className="text-muted mt-1 text-xs">
                {copy.AdminPage.users.amountHint}
              </p>
              <input
                id="credit-adjustment-amount"
                data-autofocus
                type="number"
                inputMode="numeric"
                step="1"
                min="-1000"
                max="1000"
                required
                value={amountInput}
                onChange={(event) => setAmountInput(event.target.value)}
                aria-describedby="credit-adjustment-amount-help"
                disabled={isSubmitting}
                className="border-border bg-surface focus:border-accent mt-2 min-h-11 w-full rounded-md border px-3 text-sm outline-none disabled:opacity-60"
              />
            </div>
            <div className="mt-4">
              <label htmlFor="credit-adjustment-reason" className="text-sm font-medium">
                {copy.AdminPage.users.reason}
              </label>
              <textarea
                id="credit-adjustment-reason"
                required
                minLength={3}
                maxLength={500}
                rows={3}
                value={reasonInput}
                onChange={(event) => setReasonInput(event.target.value)}
                placeholder={copy.AdminPage.users.reasonPlaceholder}
                disabled={isSubmitting}
                className="border-border bg-surface focus:border-accent mt-2 min-h-24 w-full resize-y rounded-md border px-3 py-2 text-sm outline-none disabled:opacity-60"
              />
            </div>
            {formError ? (
              <p role="alert" className="text-accent mt-3 flex items-start gap-2 text-sm">
                <AlertCircle aria-hidden="true" size={16} className="mt-0.5 shrink-0" />
                <span>{formError}</span>
              </p>
            ) : null}
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={closeCreditDialog}
                disabled={isSubmitting}
                className="border-border bg-surface hover:bg-canvas inline-flex min-h-11 items-center justify-center rounded-md border px-4 text-sm font-medium disabled:opacity-60"
              >
                {copy.AdminPage.actions.cancel}
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="bg-foreground hover:bg-accent inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold text-white transition-colors disabled:cursor-wait disabled:opacity-60"
              >
                {isSubmitting ? (
                  <LoaderCircle aria-hidden="true" size={16} className="motion-safe:animate-spin" />
                ) : (
                  <CircleDollarSign aria-hidden="true" size={16} />
                )}
                <span>
                  {isSubmitting ? copy.AdminPage.actions.saving : copy.AdminPage.users.submit}
                </span>
              </button>
            </div>
          </form>
        </AdminDialog>
      ) : null}
    </div>
  );
}
