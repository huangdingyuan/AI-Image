"use client";

import {
  AlertCircle,
  Edit3,
  LoaderCircle,
  Plus,
  Search,
  ToggleLeft,
  ToggleRight,
} from "lucide-react";
import Image from "next/image";
import { useEffect, useState } from "react";
import type { SupportedLocale } from "@/config/product";
import { adminErrorMessage, formatAdminDate, responseErrorCode } from "@/features/admin/client";
import type { AdminNotice, AdminTemplate, AdminTemplatesResponse } from "@/features/admin/types";
import { getAppMessages } from "@/features/i18n/messages";
import { AdminDialog } from "./admin-dialog";
import { TemplateFormDialog } from "./template-form-dialog";

type TemplatesPanelProps = {
  locale: SupportedLocale;
  onNotice: (notice: AdminNotice | null) => void;
};

type EditorState = { mode: "create" } | { mode: "edit"; template: AdminTemplate } | null;

export function TemplatesPanel({ locale, onNotice }: TemplatesPanelProps) {
  const copy = getAppMessages(locale);
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [reloadToken, setReloadToken] = useState(0);
  const [data, setData] = useState<AdminTemplatesResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorState>(null);
  const [toggleTarget, setToggleTarget] = useState<AdminTemplate | null>(null);
  const [toggleReason, setToggleReason] = useState("");
  const [toggleError, setToggleError] = useState<string | null>(null);
  const [togglePending, setTogglePending] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      setIsLoading(true);
      setLoadError(null);
      const params = new URLSearchParams({ page: String(page) });
      if (query) params.set("query", query);
      try {
        const response = await fetch(`/api/admin/templates?${params.toString()}`, {
          headers: { accept: "application/json" },
        });
        if (!response.ok) {
          const code = await responseErrorCode(response);
          if (active) setLoadError(adminErrorMessage(code, copy.AdminPage.errors));
          return;
        }
        const payload = (await response.json()) as AdminTemplatesResponse;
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

  function openToggle(template: AdminTemplate) {
    setToggleTarget(template);
    setToggleReason("");
    setToggleError(null);
  }

  function closeToggle() {
    if (togglePending) return;
    setToggleTarget(null);
    setToggleError(null);
  }

  async function submitToggle(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!toggleTarget) return;
    if (toggleReason.trim().length === 0) {
      setToggleError(copy.AdminPage.templates.reasonError);
      return;
    }
    const nextEnabled = !toggleTarget.enabled;
    setTogglePending(true);
    setToggleError(null);
    try {
      const response = await fetch(`/api/admin/templates/${toggleTarget.id}`, {
        method: "PATCH",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
        },
        body: JSON.stringify({ enabled: nextEnabled, reason: toggleReason }),
      });
      if (!response.ok) {
        const code = await responseErrorCode(response);
        setToggleError(adminErrorMessage(code, copy.AdminPage.errors));
        return;
      }
      setToggleTarget(null);
      onNotice({
        kind: "success",
        message: nextEnabled
          ? copy.AdminPage.templates.toggleSuccessEnable
          : copy.AdminPage.templates.toggleSuccessDisable,
      });
      setReloadToken((value) => value + 1);
    } catch {
      setToggleError(copy.AdminPage.errors.network);
    } finally {
      setTogglePending(false);
    }
  }

  const templates = data?.templates ?? [];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <form
          onSubmit={submitSearch}
          className="flex min-w-0 flex-1 flex-col gap-2 sm:max-w-xl sm:flex-row sm:items-end"
        >
          <div className="min-w-0 flex-1">
            <label htmlFor="admin-template-search" className="text-sm font-medium">
              {copy.AdminPage.templates.searchLabel}
            </label>
            <input
              id="admin-template-search"
              type="search"
              value={queryInput}
              onChange={(event) => setQueryInput(event.target.value)}
              placeholder={copy.AdminPage.templates.searchPlaceholder}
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
        <button
          type="button"
          onClick={() => setEditor({ mode: "create" })}
          className="bg-foreground hover:bg-accent inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold text-white transition-colors"
        >
          <Plus aria-hidden="true" size={16} />
          <span>{copy.AdminPage.templates.create}</span>
        </button>
      </div>

      {isLoading && !data ? (
        <div className="text-muted flex min-h-48 items-center justify-center gap-2 text-sm">
          <LoaderCircle aria-hidden="true" size={18} className="motion-safe:animate-spin" />
          <span>{copy.AdminPage.loading}</span>
        </div>
      ) : loadError && templates.length === 0 ? (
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
      ) : templates.length === 0 ? (
        <div className="border-border flex min-h-48 flex-col items-center justify-center gap-2 border-y py-8 text-center">
          <p className="font-medium">{copy.AdminPage.emptyTitle}</p>
          <p className="text-muted text-sm">{copy.AdminPage.emptyBody}</p>
        </div>
      ) : (
        <div className="border-border overflow-x-auto border-y" aria-busy={isLoading}>
          <table className="w-full min-w-[900px] border-collapse text-left text-sm">
            <thead>
              <tr className="text-muted border-border border-b text-xs">
                <th scope="col" className="py-3 pr-4 font-medium">
                  {copy.AdminPage.templates.columns.preview}
                </th>
                <th scope="col" className="py-3 pr-4 font-medium">
                  {copy.AdminPage.templates.columns.template}
                </th>
                <th scope="col" className="py-3 pr-4 font-medium">
                  {copy.AdminPage.templates.columns.order}
                </th>
                <th scope="col" className="py-3 pr-4 font-medium">
                  {copy.AdminPage.templates.columns.status}
                </th>
                <th scope="col" className="py-3 pr-4 font-medium">
                  {copy.AdminPage.templates.columns.updated}
                </th>
                <th scope="col" className="py-3 text-right font-medium">
                  {copy.AdminPage.templates.columns.actions}
                </th>
              </tr>
            </thead>
            <tbody>
              {templates.map((template) => {
                const name = locale === "en" ? template.titleEn : template.titleZh;
                return (
                  <tr key={template.id} className="border-border border-b last:border-b-0">
                    <td className="w-28 py-3 pr-4">
                      <div className="border-border bg-canvas relative aspect-[4/3] w-24 overflow-hidden rounded-md border">
                        <Image
                          src={template.coverUrl}
                          alt={copy.AdminPage.templates.previewAlt}
                          fill
                          unoptimized
                          sizes="96px"
                          className="object-cover"
                        />
                      </div>
                    </td>
                    <td className="max-w-[320px] py-3 pr-4">
                      <p className="font-medium">{name}</p>
                      <p className="text-muted mt-0.5 text-xs">{template.slug}</p>
                      <p className="text-muted mt-1 line-clamp-2 text-xs leading-5">
                        {locale === "en" ? template.descriptionEn : template.descriptionZh}
                      </p>
                    </td>
                    <td className="text-muted py-3 pr-4 text-xs tabular-nums">
                      {copy.AdminPage.templates.orderValue
                        .replace("{sortOrder}", String(template.sortOrder))
                        .replace("{ratio}", template.defaultRatio)}
                    </td>
                    <td className="py-3 pr-4 text-xs">
                      {template.enabled
                        ? copy.AdminPage.templates.enabled
                        : copy.AdminPage.templates.disabled}
                    </td>
                    <td className="text-muted py-3 pr-4 text-xs">
                      {formatAdminDate(template.updatedAt, locale)}
                    </td>
                    <td className="py-3">
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditor({ mode: "edit", template })}
                          className="border-border bg-surface hover:bg-canvas inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors"
                        >
                          <Edit3 aria-hidden="true" size={14} />
                          <span>{copy.AdminPage.templates.edit}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openToggle(template)}
                          className="border-border bg-surface hover:bg-canvas inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors"
                        >
                          {template.enabled ? (
                            <ToggleRight aria-hidden="true" size={16} />
                          ) : (
                            <ToggleLeft aria-hidden="true" size={16} />
                          )}
                          <span>
                            {template.enabled
                              ? copy.AdminPage.templates.disable
                              : copy.AdminPage.templates.enable}
                          </span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {loadError && templates.length > 0 ? (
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

      {editor ? (
        <TemplateFormDialog
          locale={locale}
          mode={editor.mode}
          template={editor.mode === "edit" ? editor.template : undefined}
          onClose={() => setEditor(null)}
          onSaved={(notice) => {
            setEditor(null);
            onNotice(notice);
            setReloadToken((value) => value + 1);
          }}
        />
      ) : null}

      {toggleTarget ? (
        <AdminDialog
          titleId="template-toggle-title"
          descriptionId="template-toggle-description"
          onClose={closeToggle}
          closeLabel={copy.AdminPage.actions.close}
          pending={togglePending}
        >
          <form noValidate onSubmit={(event) => void submitToggle(event)}>
            <h2 id="template-toggle-title" className="text-lg font-semibold">
              {toggleTarget.enabled
                ? copy.AdminPage.templates.toggleTitleDisable
                : copy.AdminPage.templates.toggleTitleEnable}
            </h2>
            <p id="template-toggle-description" className="text-muted mt-1 text-sm leading-6">
              {(toggleTarget.enabled
                ? copy.AdminPage.templates.toggleDescriptionDisable
                : copy.AdminPage.templates.toggleDescriptionEnable
              ).replace("{name}", locale === "en" ? toggleTarget.titleEn : toggleTarget.titleZh)}
            </p>
            <div className="mt-5">
              <label htmlFor="template-toggle-reason" className="text-sm font-medium">
                {copy.AdminPage.templates.fields.reason}
              </label>
              <p id="template-toggle-reason-help" className="text-muted mt-1 text-xs">
                {copy.AdminPage.templates.toggleReasonHint}
              </p>
              <textarea
                id="template-toggle-reason"
                data-autofocus
                required
                maxLength={500}
                rows={3}
                value={toggleReason}
                onChange={(event) => setToggleReason(event.target.value)}
                aria-describedby="template-toggle-reason-help"
                disabled={togglePending}
                className="border-border bg-surface focus:border-accent mt-2 min-h-24 w-full resize-y rounded-md border px-3 py-2 text-sm outline-none disabled:opacity-60"
              />
            </div>
            {toggleError ? (
              <p role="alert" className="text-accent mt-3 flex items-start gap-2 text-sm">
                <AlertCircle aria-hidden="true" size={16} className="mt-0.5 shrink-0" />
                <span>{toggleError}</span>
              </p>
            ) : null}
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={closeToggle}
                disabled={togglePending}
                className="border-border bg-surface hover:bg-canvas inline-flex min-h-11 items-center justify-center rounded-md border px-4 text-sm font-medium disabled:opacity-60"
              >
                {copy.AdminPage.actions.cancel}
              </button>
              <button
                type="submit"
                disabled={togglePending}
                className="bg-foreground hover:bg-accent inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold text-white transition-colors disabled:cursor-wait disabled:opacity-60"
              >
                {togglePending ? (
                  <LoaderCircle aria-hidden="true" size={16} className="motion-safe:animate-spin" />
                ) : toggleTarget.enabled ? (
                  <ToggleRight aria-hidden="true" size={16} />
                ) : (
                  <ToggleLeft aria-hidden="true" size={16} />
                )}
                <span>
                  {togglePending
                    ? copy.AdminPage.actions.saving
                    : toggleTarget.enabled
                      ? copy.AdminPage.templates.toggleSubmitDisable
                      : copy.AdminPage.templates.toggleSubmitEnable}
                </span>
              </button>
            </div>
          </form>
        </AdminDialog>
      ) : null}
    </div>
  );
}
