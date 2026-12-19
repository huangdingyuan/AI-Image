"use client";

import {
  AlertCircle,
  CircleDollarSign,
  Clock3,
  Download,
  ImageOff,
  LoaderCircle,
  RotateCcw,
} from "lucide-react";
import Image from "next/image";
import type { SupportedLocale } from "@/config/product";
import type { WorkspaceMessages } from "@/features/generation/messages";
import {
  normalizeGenerationErrorCode,
  type GenerationItemStatus,
} from "@/features/generation/schema";

export type GenerationResultCardProps = {
  locale: SupportedLocale;
  copy: WorkspaceMessages;
  prompt: string;
  status: GenerationItemStatus;
  workId?: string | null;
  errorCode?: string | null;
  createdAt?: string;
  showPrompt?: boolean;
  priority?: boolean;
  onRetry?: () => void;
  isRetrying?: boolean;
};

function formatCreatedAt(createdAt: string | undefined, locale: SupportedLocale) {
  if (!createdAt) return null;
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function GenerationResultCard({
  locale,
  copy,
  prompt,
  status,
  workId = null,
  errorCode = null,
  createdAt,
  showPrompt = true,
  priority = false,
  onRetry,
  isRetrying = false,
}: GenerationResultCardProps) {
  const createdAtLabel = formatCreatedAt(createdAt, locale);
  const normalizedErrorCode = errorCode ? normalizeGenerationErrorCode(errorCode) : null;
  const failed = status === "failed";
  const unavailable = status === "succeeded" && !workId;
  const errorMessage =
    copy.errors[normalizedErrorCode ?? "internal_error"] ?? copy.errors.internal_error;
  const statusLabel = unavailable ? copy.statuses.unavailable : copy.statuses[status];
  const imageAlt = copy.results.imageAlt.replace("{prompt}", prompt);

  return (
    <article className="border-border bg-surface flex min-w-0 flex-col overflow-hidden rounded-lg border">
      <div className="border-border bg-canvas relative aspect-[4/3] overflow-hidden border-b">
        {status === "succeeded" && workId ? (
          <Image
            src={`/api/works/${workId}/image`}
            alt={imageAlt}
            fill
            unoptimized
            loading={priority ? "eager" : "lazy"}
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
            <p className="text-xs font-medium">{statusLabel}</p>
          </div>
        ) : (
          <div className="text-muted flex h-full flex-col items-center justify-center gap-2">
            {status === "queued" ? (
              <Clock3 aria-hidden="true" size={22} />
            ) : (
              <LoaderCircle aria-hidden="true" size={22} className="motion-safe:animate-spin" />
            )}
            <span className="text-xs font-medium">{statusLabel}</span>
          </div>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 p-3">
        <div className="min-w-0">
          {showPrompt ? (
            <p className="text-foreground line-clamp-2 text-sm leading-5 break-words">{prompt}</p>
          ) : null}
          <div className="text-muted mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            {!failed && !unavailable ? <span>{statusLabel}</span> : null}
            {createdAtLabel ? <span>{createdAtLabel}</span> : null}
          </div>
        </div>

        {failed ? (
          <div className="mt-auto flex flex-col gap-2.5">
            <p className="text-foreground text-xs leading-5">{errorMessage}</p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-muted inline-flex items-center gap-1 text-xs">
                <CircleDollarSign aria-hidden="true" size={14} />
                {copy.results.refunded}
              </span>
              {onRetry ? (
                <button
                  type="button"
                  onClick={onRetry}
                  disabled={isRetrying}
                  className="border-border hover:bg-canvas inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors disabled:cursor-wait disabled:opacity-60"
                >
                  <RotateCcw aria-hidden="true" size={14} />
                  <span>{isRetrying ? copy.results.retrying : copy.results.retry}</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : status === "succeeded" && workId ? (
          <a
            href={`/api/works/${workId}/download`}
            className="border-border hover:bg-canvas mt-auto inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors"
          >
            <Download aria-hidden="true" size={14} />
            <span>{copy.results.download}</span>
          </a>
        ) : unavailable ? (
          <p className="text-muted mt-auto text-xs leading-5">{copy.results.unavailable}</p>
        ) : null}
      </div>
    </article>
  );
}
