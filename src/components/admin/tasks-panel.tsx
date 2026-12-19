"use client";

import { AlertCircle, ListChecks, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import type { SupportedLocale } from "@/config/product";
import { adminErrorMessage, formatAdminDate, responseErrorCode } from "@/features/admin/client";
import type {
  AdminItemStatus,
  AdminTask,
  AdminTasksResponse,
  AdminTaskStatus,
} from "@/features/admin/types";
import { getAppMessages } from "@/features/i18n/messages";

type TaskFilter = "all" | AdminTaskStatus;

const taskFilters: TaskFilter[] = [
  "all",
  "queued",
  "processing",
  "completed",
  "partially_failed",
  "failed",
];
const itemStatuses: AdminItemStatus[] = [
  "queued",
  "submitting",
  "processing",
  "finalizing",
  "succeeded",
  "failed",
];

function refundLabel(task: AdminTask, copy: ReturnType<typeof getAppMessages>) {
  const failedCount = task.itemStatusCounts.failed;
  if (failedCount === 0) return copy.AdminPage.tasks.refundNone;
  if (task.unrefundedFailedCount > 0) {
    return copy.AdminPage.tasks.refundPending.replace(
      "{count}",
      String(task.unrefundedFailedCount),
    );
  }
  return copy.AdminPage.tasks.refundComplete
    .replace("{refunded}", String(task.refundedCount))
    .replace("{failed}", String(failedCount));
}

export function TasksPanel({ locale }: { locale: SupportedLocale }) {
  const copy = getAppMessages(locale);
  const [filter, setFilter] = useState<TaskFilter>("all");
  const [page, setPage] = useState(1);
  const [reloadToken, setReloadToken] = useState(0);
  const [data, setData] = useState<AdminTasksResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setIsLoading(true);
      setLoadError(null);
      const params = new URLSearchParams();
      if (filter !== "all") params.set("status", filter);
      params.set("page", String(page));
      try {
        const response = await fetch(`/api/admin/tasks?${params.toString()}`, {
          headers: { accept: "application/json" },
        });
        if (!response.ok) {
          const code = await responseErrorCode(response);
          if (active) setLoadError(adminErrorMessage(code, copy.AdminPage.errors));
          return;
        }
        const payload = (await response.json()) as AdminTasksResponse;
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
  }, [copy.AdminPage.errors, filter, page, reloadToken]);

  function changeFilter(nextFilter: TaskFilter) {
    if (nextFilter === filter) return;
    setFilter(nextFilter);
    setPage(1);
  }

  const tasks = data?.tasks ?? [];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div
        role="group"
        aria-label={copy.AdminPage.tasks.filterLabel}
        className="border-border bg-surface inline-flex w-fit max-w-full items-center gap-0.5 overflow-x-auto rounded-md border p-0.5"
      >
        {taskFilters.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            disabled={isLoading}
            onClick={() => changeFilter(value)}
            className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-[4px] px-3 text-xs font-medium transition-colors disabled:opacity-60 ${
              filter === value
                ? "bg-foreground text-white"
                : "text-muted hover:bg-canvas hover:text-foreground"
            }`}
          >
            {copy.AdminPage.tasks.filters[value]}
          </button>
        ))}
      </div>

      {isLoading && !data ? (
        <div className="text-muted flex min-h-48 items-center justify-center gap-2 text-sm">
          <LoaderCircle aria-hidden="true" size={18} className="motion-safe:animate-spin" />
          <span>{copy.AdminPage.loading}</span>
        </div>
      ) : loadError && tasks.length === 0 ? (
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
      ) : tasks.length === 0 ? (
        <div className="border-border flex min-h-48 flex-col items-center justify-center gap-2 border-y py-8 text-center">
          <ListChecks aria-hidden="true" size={22} className="text-muted" />
          <p className="font-medium">{copy.AdminPage.emptyTitle}</p>
          <p className="text-muted text-sm">{copy.AdminPage.emptyBody}</p>
        </div>
      ) : (
        <div className="border-border overflow-x-auto border-y" aria-busy={isLoading}>
          <table className="w-full min-w-[1080px] border-collapse text-left text-sm">
            <thead>
              <tr className="text-muted border-border border-b text-xs">
                <th scope="col" className="py-3 pr-4 font-medium">
                  {copy.AdminPage.tasks.columns.status}
                </th>
                <th scope="col" className="py-3 pr-4 font-medium">
                  {copy.AdminPage.tasks.columns.batch}
                </th>
                <th scope="col" className="py-3 pr-4 font-medium">
                  {copy.AdminPage.tasks.columns.promptLength}
                </th>
                <th scope="col" className="py-3 pr-4 font-medium">
                  {copy.AdminPage.tasks.columns.items}
                </th>
                <th scope="col" className="py-3 pr-4 font-medium">
                  {copy.AdminPage.tasks.columns.retries}
                </th>
                <th scope="col" className="py-3 pr-4 font-medium">
                  {copy.AdminPage.tasks.columns.refund}
                </th>
                <th scope="col" className="py-3 pr-4 font-medium">
                  {copy.AdminPage.tasks.columns.timestamps}
                </th>
                <th scope="col" className="py-3 font-medium">
                  {copy.AdminPage.tasks.columns.errors}
                </th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((task) => (
                <tr key={task.batchId} className="border-border border-b align-top last:border-b-0">
                  <td className="py-3 pr-4 text-xs font-medium">
                    {copy.AdminPage.tasks.filters[task.status]}
                  </td>
                  <td className="max-w-[260px] py-3 pr-4 text-xs">
                    <p className="break-all" title={task.batchId}>
                      {task.batchId}
                    </p>
                    <p className="text-muted mt-1 break-all" title={task.userId}>
                      {copy.AdminPage.tasks.user.replace("{id}", task.userId)}
                    </p>
                  </td>
                  <td className="py-3 pr-4 text-xs tabular-nums">
                    {copy.AdminPage.tasks.promptLength.replace(
                      "{count}",
                      String(task.promptLength),
                    )}
                  </td>
                  <td className="py-3 pr-4 text-xs">
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                      {itemStatuses.map((status) => (
                        <span key={status} className="whitespace-nowrap">
                          {copy.AdminPage.tasks.items[status]}{" "}
                          <strong className="font-semibold tabular-nums">
                            {task.itemStatusCounts[status]}
                          </strong>
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="py-3 pr-4 text-xs tabular-nums">
                    {copy.AdminPage.tasks.retries.replace("{count}", String(task.retryCount))}
                  </td>
                  <td className="py-3 pr-4 text-xs">{refundLabel(task, copy)}</td>
                  <td className="text-muted py-3 pr-4 text-[11px] leading-5">
                    <p>
                      {copy.AdminPage.tasks.created.replace(
                        "{date}",
                        formatAdminDate(task.createdAt, locale),
                      )}
                    </p>
                    <p>
                      {copy.AdminPage.tasks.completed.replace(
                        "{date}",
                        task.completedAt
                          ? formatAdminDate(task.completedAt, locale)
                          : copy.AdminPage.tasks.completedEmpty,
                      )}
                    </p>
                    <p>
                      {copy.AdminPage.tasks.updated.replace(
                        "{date}",
                        formatAdminDate(task.updatedAt, locale),
                      )}
                    </p>
                  </td>
                  <td className="max-w-[180px] py-3 text-xs">
                    {task.errorCodes.length === 0 ? (
                      <span className="text-muted">{copy.AdminPage.tasks.completedEmpty}</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {task.errorCodes.map((code) => (
                          <code
                            key={code}
                            className="border-border bg-surface rounded border px-1.5 py-1 text-[11px]"
                          >
                            {code}
                          </code>
                        ))}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {loadError && tasks.length > 0 ? (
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
    </div>
  );
}
