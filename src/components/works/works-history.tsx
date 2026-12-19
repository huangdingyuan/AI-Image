"use client";

import {
  AlertCircle,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  Download,
  ImageIcon,
  ImageOff,
  LoaderCircle,
  RotateCcw,
  Trash2,
} from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import type { SupportedLocale } from "@/config/product";
import { getWorkspaceMessages } from "@/features/generation/messages";
import { normalizeGenerationErrorCode } from "@/features/generation/schema";
import { getAppMessages } from "@/features/i18n/messages";
import { parseWorksHistoryResponse, worksErrorCode } from "@/features/works/schema";
import type {
  WorksHistoryBatch,
  WorksHistoryItem,
  WorksHistoryResponse,
} from "@/features/works/types";

type WorksFilter = "all" | "active" | "completed" | "failed";

export type WorksHistoryProps = {
  locale: SupportedLocale;
  initialData: WorksHistoryResponse;
};

function formatDate(value: string, locale: SupportedLocale) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function retryHref(locale: SupportedLocale, batch: WorksHistoryBatch) {
  return `/${locale}?prompt=${encodeURIComponent(batch.prompt)}&aspectRatio=${encodeURIComponent(batch.aspectRatio)}&count=1`;
}

function historyUrl(filter: WorksFilter, cursor?: string | null) {
  const params = new URLSearchParams();
  if (filter !== "all") params.set("status", filter);
  if (cursor) params.set("cursor", cursor);
  const query = params.toString();
  return query ? `/api/works?${query}` : "/api/works";
}

export function WorksHistory({ locale, initialData }: WorksHistoryProps) {
  const copy = getAppMessages(locale);
  const workspaceCopy = getWorkspaceMessages(locale);
  const [batches, setBatches] = useState(initialData.batches);
  const [nextCursor, setNextCursor] = useState(initialData.nextCursor);
  const [filter, setFilter] = useState<WorksFilter>("all");
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<"generic" | "unauthorized" | null>(null);
  const [confirmingWorkId, setConfirmingWorkId] = useState<string | null>(null);
  const [deletingWorkId, setDeletingWorkId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const filterOptions: Array<{ value: WorksFilter; label: string }> = [
    { value: "all", label: copy.WorksPage.filters.all },
    { value: "active", label: copy.WorksPage.filters.inProgress },
    { value: "completed", label: copy.WorksPage.filters.completed },
    { value: "failed", label: copy.WorksPage.filters.failed },
  ];

  async function fetchPage(nextFilter: WorksFilter, cursor?: string | null) {
    const response = await fetch(historyUrl(nextFilter, cursor), {
      headers: { accept: "application/json" },
    });
    if (!response.ok) {
      const code = await worksErrorCode(response);
      throw new Error(code === "unauthorized" ? "unauthorized" : "generic");
    }
    return parseWorksHistoryResponse(await response.json());
  }

  async function loadFirst(nextFilter: WorksFilter) {
    if (isLoading) return;
    setFilter(nextFilter);
    setIsLoading(true);
    setLoadError(null);
    setActionError(null);
    setNotice(null);
    try {
      const page = await fetchPage(nextFilter);
      setBatches(page.batches);
      setNextCursor(page.nextCursor);
    } catch (error) {
      setLoadError(
        error instanceof Error && error.message === "unauthorized" ? "unauthorized" : "generic",
      );
    } finally {
      setIsLoading(false);
    }
  }

  function changeFilter(nextFilter: WorksFilter) {
    if (nextFilter === filter || isLoading) return;
    void loadFirst(nextFilter);
  }

  async function loadMore() {
    if (!nextCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    setLoadError(null);
    try {
      const page = await fetchPage(filter, nextCursor);
      setBatches((current) => [...current, ...page.batches]);
      setNextCursor(page.nextCursor);
    } catch (error) {
      setLoadError(
        error instanceof Error && error.message === "unauthorized" ? "unauthorized" : "generic",
      );
    } finally {
      setIsLoadingMore(false);
    }
  }

  async function deleteWork(workId: string) {
    setDeletingWorkId(workId);
    setActionError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/works/${workId}`, { method: "DELETE" });
      if (!response.ok) {
        const code = await worksErrorCode(response);
        const message =
          code === "unauthorized"
            ? copy.WorksPage.errors.unauthorized
            : code === "forbidden"
              ? copy.WorksPage.errors.forbidden
              : code === "not_found"
                ? copy.WorksPage.errors.not_found
                : copy.WorksPage.errors.generic;
        setActionError(message);
        return;
      }
      setBatches((current) =>
        current.map((batch) => ({
          ...batch,
          items: batch.items.map((item) =>
            item.work?.id === workId ? { ...item, work: null } : item,
          ),
        })),
      );
      setConfirmingWorkId(null);
      setNotice(copy.WorksPage.deleted);
    } catch {
      setActionError(copy.WorksPage.errors.generic);
    } finally {
      setDeletingWorkId(null);
    }
  }

  function batchNotice(batch: WorksHistoryBatch) {
    if (batch.status === "partially_failed") return copy.WorksPage.partialNotice;
    if (batch.status === "failed") return copy.WorksPage.failedNotice;
    return null;
  }

  function renderItem(item: WorksHistoryItem, batch: WorksHistoryBatch) {
    const work = item.work;
    const unavailable = item.status === "succeeded" && work === null;
    const failed = item.status === "failed";
    const active = ["queued", "submitting", "processing", "finalizing"].includes(item.status);
    const normalizedErrorCode = normalizeGenerationErrorCode(item.errorCode) ?? "internal_error";
    const statusLabel = active
      ? workspaceCopy.statuses[item.status as keyof typeof workspaceCopy.statuses]
      : failed
        ? workspaceCopy.statuses.failed
        : unavailable
          ? workspaceCopy.statuses.unavailable
          : workspaceCopy.statuses.succeeded;
    const imageAlt = workspaceCopy.results.imageAlt.replace("{prompt}", batch.prompt);

    return (
      <article
        key={item.itemId}
        className="border-border bg-surface flex min-w-0 flex-col overflow-hidden rounded-lg border"
      >
        <div className="border-border bg-canvas relative aspect-[4/3] overflow-hidden border-b">
          {work ? (
            <Image
              src={`/api/works/${work.id}/image`}
              alt={imageAlt}
              fill
              unoptimized
              sizes="(min-width: 1280px) 30vw, (min-width: 640px) 44vw, 92vw"
              className="object-cover"
            />
          ) : failed ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center">
              <AlertCircle aria-hidden="true" size={22} className="text-accent" />
              <p className="text-sm font-medium">{statusLabel}</p>
            </div>
          ) : unavailable ? (
            <div className="text-muted flex h-full flex-col items-center justify-center gap-2 px-4 text-center">
              <ImageOff aria-hidden="true" size={22} />
              <p className="text-sm font-medium">{statusLabel}</p>
            </div>
          ) : (
            <div className="text-muted flex h-full flex-col items-center justify-center gap-2">
              {item.status === "queued" ? (
                <Clock3 aria-hidden="true" size={22} />
              ) : (
                <LoaderCircle aria-hidden="true" size={22} className="motion-safe:animate-spin" />
              )}
              <span className="text-xs font-medium">{statusLabel}</span>
            </div>
          )}
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 p-3">
          <div className="text-muted flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>{failed || unavailable ? statusLabel : workspaceCopy.statuses.succeeded}</span>
            <span>{formatDate(batch.createdAt, locale)}</span>
          </div>

          {failed ? (
            <div className="flex flex-col gap-2.5">
              <p className="text-foreground text-xs leading-5">
                {workspaceCopy.errors[normalizedErrorCode]}
              </p>
              {item.refunded ? (
                <span className="text-muted inline-flex items-center gap-1 text-xs">
                  <CircleDollarSign aria-hidden="true" size={14} />
                  {copy.WorksPage.refunded}
                </span>
              ) : null}
              <a
                href={retryHref(locale, batch)}
                className="border-border hover:bg-canvas inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors"
              >
                <RotateCcw aria-hidden="true" size={14} />
                <span>{copy.WorksPage.retry}</span>
              </a>
            </div>
          ) : unavailable ? (
            <p className="text-muted text-xs leading-5">{copy.WorksPage.unavailable}</p>
          ) : active ? (
            <p className="text-muted text-xs leading-5">{copy.WorksPage.processingBody}</p>
          ) : work ? (
            confirmingWorkId === work.id ? (
              <div
                role="alertdialog"
                aria-labelledby={`delete-title-${work.id}`}
                className="border-border flex flex-col gap-2 border-t pt-3"
              >
                <p id={`delete-title-${work.id}`} className="text-sm font-semibold">
                  {copy.WorksPage.confirmTitle}
                </p>
                <p className="text-muted text-xs leading-5">{copy.WorksPage.confirmBody}</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    autoFocus
                    disabled={deletingWorkId === work.id}
                    onClick={() => void deleteWork(work.id)}
                    className="bg-accent text-foreground hover:bg-foreground inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors hover:text-white disabled:cursor-wait disabled:opacity-60"
                  >
                    {deletingWorkId === work.id ? (
                      <LoaderCircle
                        aria-hidden="true"
                        size={14}
                        className="motion-safe:animate-spin"
                      />
                    ) : (
                      <Trash2 aria-hidden="true" size={14} />
                    )}
                    <span>
                      {deletingWorkId === work.id
                        ? copy.WorksPage.deleting
                        : copy.WorksPage.confirmDelete}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={deletingWorkId === work.id}
                    onClick={() => setConfirmingWorkId(null)}
                    className="border-border hover:bg-canvas inline-flex min-h-11 items-center justify-center rounded-md border px-3 text-xs font-medium transition-colors disabled:opacity-60"
                  >
                    {copy.WorksPage.cancel}
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-auto grid grid-cols-2 gap-2">
                <a
                  href={`/api/works/${work.id}/download`}
                  className="border-border hover:bg-canvas inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors"
                >
                  <Download aria-hidden="true" size={14} />
                  <span>{copy.WorksPage.download}</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setNotice(null);
                    setActionError(null);
                    setConfirmingWorkId(work.id);
                  }}
                  className="border-border hover:bg-canvas inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors"
                >
                  <Trash2 aria-hidden="true" size={14} />
                  <span>{copy.WorksPage.delete}</span>
                </button>
              </div>
            )
          ) : null}
        </div>
      </article>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold">{copy.WorksPage.title}</h1>
          <p className="text-muted mt-1 max-w-2xl text-sm leading-6">
            {copy.WorksPage.description}
          </p>
        </div>
        <div
          role="group"
          aria-label={copy.WorksPage.filterLabel}
          className="border-border bg-surface inline-flex w-fit max-w-full items-center gap-0.5 overflow-x-auto rounded-md border p-0.5"
        >
          {filterOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={filter === option.value}
              disabled={isLoading}
              onClick={() => changeFilter(option.value)}
              className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-[4px] px-3 text-xs font-medium transition-colors disabled:opacity-60 ${
                filter === option.value
                  ? "bg-foreground text-white"
                  : "text-muted hover:bg-canvas hover:text-foreground"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div aria-live="polite" className="min-h-5">
        {notice ? (
          <p className="text-foreground inline-flex items-center gap-2 text-sm">
            <CheckCircle2 aria-hidden="true" size={16} className="text-accent" />
            {notice}
          </p>
        ) : actionError ? (
          <p role="alert" className="text-foreground inline-flex items-center gap-2 text-sm">
            <AlertCircle aria-hidden="true" size={16} className="text-accent" />
            {actionError}
          </p>
        ) : null}
      </div>

      {isLoading ? (
        <div className="text-muted flex min-h-44 items-center justify-center gap-2 text-sm">
          <LoaderCircle aria-hidden="true" size={18} className="motion-safe:animate-spin" />
          <span>{copy.WorksPage.loading}</span>
        </div>
      ) : loadError && batches.length === 0 ? (
        <div className="border-border flex min-h-44 flex-col items-center justify-center gap-3 border-y py-8 text-center">
          <AlertCircle aria-hidden="true" size={22} className="text-accent" />
          <p className="text-sm">
            {loadError === "unauthorized"
              ? copy.WorksPage.errors.unauthorized
              : copy.WorksPage.loadError}
          </p>
          {loadError === "unauthorized" ? (
            <a
              href={`/${locale}/login?returnTo=${encodeURIComponent(`/${locale}/works`)}`}
              className="bg-foreground hover:bg-accent inline-flex min-h-11 items-center rounded-md px-4 text-sm font-medium text-white transition-colors"
            >
              {copy.Auth.login.submit}
            </a>
          ) : (
            <button
              type="button"
              onClick={() => void loadFirst(filter)}
              className="border-border hover:bg-canvas inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium"
            >
              {copy.Common.retry}
            </button>
          )}
        </div>
      ) : batches.length === 0 ? (
        <div className="border-border flex min-h-64 flex-col items-center justify-center gap-3 border-y py-10 text-center">
          <span className="border-border bg-surface inline-flex size-12 items-center justify-center rounded-md border">
            <ImageIcon aria-hidden="true" size={20} />
          </span>
          <div>
            <p className="font-medium">{copy.WorksPage.emptyTitle}</p>
            <p className="text-muted mt-1 text-sm">{copy.WorksPage.emptyBody}</p>
          </div>
          <a
            href={`/${locale}`}
            className="bg-foreground hover:bg-accent inline-flex min-h-11 items-center gap-2 rounded-md px-4 text-sm font-medium text-white transition-colors"
          >
            <RotateCcw aria-hidden="true" size={15} />
            {copy.WorksPage.startGenerating}
          </a>
        </div>
      ) : (
        <div className="flex flex-col gap-7">
          {batches.map((batch) => {
            const noticeText = batchNotice(batch);
            return (
              <section key={batch.batchId} aria-labelledby={`batch-${batch.batchId}`}>
                <div className="mb-3 flex min-w-0 flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h2
                      id={`batch-${batch.batchId}`}
                      className="line-clamp-2 text-sm font-semibold break-words"
                    >
                      {batch.prompt}
                    </h2>
                    <div className="text-muted mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      <span>{workspaceCopy.statuses[batch.status]}</span>
                      <span>{formatDate(batch.createdAt, locale)}</span>
                      <span>
                        {copy.WorksPage.imageCount.replace("{count}", String(batch.requestedCount))}
                      </span>
                    </div>
                    {noticeText ? (
                      <p className="text-muted mt-1 text-xs leading-5">{noticeText}</p>
                    ) : null}
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {batch.items.map((item) => renderItem(item, batch))}
                </div>
              </section>
            );
          })}

          {nextCursor ? (
            <button
              type="button"
              disabled={isLoadingMore}
              onClick={() => void loadMore()}
              className="border-border bg-surface hover:bg-canvas inline-flex min-h-11 items-center justify-center gap-2 self-center rounded-md border px-5 text-sm font-medium transition-colors disabled:cursor-wait disabled:opacity-60"
            >
              {isLoadingMore ? (
                <LoaderCircle aria-hidden="true" size={16} className="motion-safe:animate-spin" />
              ) : null}
              {isLoadingMore ? copy.WorksPage.loadingMore : copy.WorksPage.loadMore}
            </button>
          ) : null}
          {loadError && batches.length > 0 ? (
            <div
              role="alert"
              className="text-muted flex flex-wrap items-center justify-center gap-3 text-sm"
            >
              <span>
                {loadError === "unauthorized"
                  ? copy.WorksPage.errors.unauthorized
                  : copy.WorksPage.loadError}
              </span>
              {loadError === "unauthorized" ? (
                <a
                  href={`/${locale}/login?returnTo=${encodeURIComponent(`/${locale}/works`)}`}
                  className="border-border hover:bg-canvas inline-flex min-h-11 items-center rounded-md border px-3 font-medium"
                >
                  {copy.Auth.login.submit}
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => void loadFirst(filter)}
                  className="border-border hover:bg-canvas inline-flex min-h-11 items-center rounded-md border px-3 font-medium"
                >
                  {copy.Common.retry}
                </button>
              )}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
