"use client";

import { ImageIcon, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { SupportedLocale } from "@/config/product";
import { useRouter } from "@/i18n/navigation";
import { getWorkspaceMessages, type WorkspaceMessages } from "@/features/generation/messages";
import {
  clearGenerationDraft,
  composeGenerationPrompt,
  DEFAULT_GENERATION_DRAFT,
  fetchGenerationBatch,
  GenerationRequestError,
  normalizeGenerationErrorCode,
  readGenerationDraft,
  requestGeneration,
  saveGenerationDraft,
  type GenerationBatchResponse,
  type GenerationDraft,
  type GenerationUiErrorCode,
  type RecentWork,
  type WorkspaceBatch,
} from "@/features/generation/schema";
import { useGenerationPolling } from "@/features/generation/use-generation-polling";
import { TemplateStrip } from "@/features/templates/template-strip";
import type { TemplateView } from "@/features/templates/types";
import { GenerationResultCard } from "@/features/works/generation-result-card";
import { PromptPanel } from "./prompt-panel";

export type WorkspaceShellProps = {
  locale: SupportedLocale;
  isAuthenticated: boolean;
  credits: number | null;
  templates: TemplateView[];
  initialBatches: WorkspaceBatch[];
  recentWorks: RecentWork[];
  initialDraft?: Partial<GenerationDraft>;
};

type IdempotencyRecord = {
  key: string;
  completed: boolean;
};

type BatchPollerProps = {
  batch: WorkspaceBatch;
  onUpdate: (batchId: string, response: GenerationBatchResponse) => void;
  onError: () => void;
};

function createClientUuid() {
  if (typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }

  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`;
}

function localizedReturnPath(locale: SupportedLocale) {
  if (typeof window === "undefined") return `/${locale}`;
  const { pathname, search, hash } = window.location;
  const isLocalizedPath = pathname === `/${locale}` || pathname.startsWith(`/${locale}/`);
  return isLocalizedPath ? `${pathname}${search}${hash}` : `/${locale}`;
}

function BatchPoller({ batch, onUpdate, onError }: BatchPollerProps) {
  useGenerationPolling(batch.batchId, {
    fetchBatch: (batchId) => fetchGenerationBatch(batchId),
    onUpdate: (response) => onUpdate(batch.batchId, response),
    onError,
    startedAt: batch.createdAt,
  });
  return null;
}

function BatchNotice({ batch, copy }: { batch: WorkspaceBatch; copy: WorkspaceMessages }) {
  if (batch.status === "partially_failed") {
    return <p className="text-muted mt-1 text-xs">{copy.results.partialNotice}</p>;
  }
  if (batch.status === "failed") {
    return <p className="text-muted mt-1 text-xs">{copy.results.failedNotice}</p>;
  }
  return null;
}

export function WorkspaceShell({
  locale,
  isAuthenticated,
  credits: initialCredits,
  templates,
  initialBatches,
  recentWorks,
  initialDraft,
}: WorkspaceShellProps) {
  const copy = getWorkspaceMessages(locale);
  const router = useRouter();
  const [draft, setDraft] = useState<GenerationDraft>({
    ...DEFAULT_GENERATION_DRAFT,
    ...initialDraft,
  });
  const [credits, setCredits] = useState<number | null>(initialCredits);
  const [batches, setBatches] = useState<WorkspaceBatch[]>(initialBatches);
  const batchesRef = useRef(initialBatches);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitErrorCode, setSubmitErrorCode] = useState<GenerationUiErrorCode | null>(null);
  const [pollError, setPollError] = useState(false);
  const [retryingBatchId, setRetryingBatchId] = useState<string | null>(null);
  const idempotencyRecords = useRef(new Map<string, IdempotencyRecord>());

  useEffect(() => {
    let active = true;
    let restoredDraft: GenerationDraft | null = null;
    try {
      restoredDraft = readGenerationDraft(window.sessionStorage);
    } catch {
      return;
    }
    if (!restoredDraft) return;

    const templateStillEnabled =
      restoredDraft.templateId === null ||
      templates.some((template) => template.id === restoredDraft.templateId);
    const nextDraft = templateStillEnabled ? restoredDraft : { ...restoredDraft, templateId: null };

    queueMicrotask(() => {
      if (!active) return;
      setDraft(nextDraft);
      clearGenerationDraft(window.sessionStorage);
    });

    return () => {
      active = false;
    };
  }, [templates]);

  function updateBatches(nextBatches: WorkspaceBatch[]) {
    batchesRef.current = nextBatches;
    setBatches(nextBatches);
  }

  function applyBatchUpdate(batchId: string, response: GenerationBatchResponse) {
    const previous = batchesRef.current.find((batch) => batch.batchId === batchId);
    if (!previous) return;

    const nextBatch: WorkspaceBatch = {
      ...previous,
      ...response,
    };
    const nextBatches = batchesRef.current.map((batch) =>
      batch.batchId === batchId ? nextBatch : batch,
    );
    updateBatches(nextBatches);

    const previousFailures = previous.items.filter((item) => item.status === "failed").length;
    const nextFailures = response.items.filter((item) => item.status === "failed").length;
    const newlyFailed = Math.max(0, nextFailures - previousFailures);
    if (newlyFailed > 0) {
      setCredits((current) => (current === null ? null : current + newlyFailed));
    }
    setPollError(false);
  }

  function idempotencyKeyFor(fingerprint: string) {
    const existing = idempotencyRecords.current.get(fingerprint);
    if (existing && !existing.completed) return existing.key;

    const record: IdempotencyRecord = {
      key: createClientUuid(),
      completed: false,
    };
    idempotencyRecords.current.set(fingerprint, record);
    return record.key;
  }

  function redirectToLogin(currentDraft: GenerationDraft) {
    try {
      saveGenerationDraft(window.sessionStorage, currentDraft);
    } catch {
      // Redirect still proceeds when browser storage is unavailable.
    }
    const returnTo = localizedReturnPath(locale);
    router.push(`/login?returnTo=${encodeURIComponent(returnTo)}`);
  }

  async function submitDraft(submittedDraft: GenerationDraft, retryBatchId: string | null = null) {
    if (isSubmitting) return;
    const selectedTemplate =
      templates.find((template) => template.id === submittedDraft.templateId) ?? null;
    const submittedPrompt = composeGenerationPrompt(submittedDraft, selectedTemplate);

    if (!isAuthenticated) {
      redirectToLogin(submittedDraft);
      return;
    }

    setIsSubmitting(true);
    setSubmitErrorCode(null);
    setRetryingBatchId(retryBatchId);

    try {
      const fingerprint = JSON.stringify([
        submittedPrompt,
        submittedDraft.aspectRatio,
        submittedDraft.count,
      ]);
      const idempotencyKey = idempotencyKeyFor(fingerprint);
      const result = await requestGeneration({
        prompt: submittedPrompt,
        aspectRatio: submittedDraft.aspectRatio,
        count: submittedDraft.count,
        idempotencyKey,
      });
      const record = idempotencyRecords.current.get(fingerprint);
      if (record) record.completed = true;

      const optimisticBatch: WorkspaceBatch = {
        batchId: result.batchId,
        status: "queued",
        requestedCount: submittedDraft.count,
        prompt: submittedPrompt,
        aspectRatio: submittedDraft.aspectRatio,
        createdAt: new Date().toISOString(),
        items: result.itemIds.map((itemId) => ({
          itemId,
          status: "queued",
          errorCode: null,
          workId: null,
        })),
      };
      const alreadyPresent = batchesRef.current.some((batch) => batch.batchId === result.batchId);
      updateBatches(
        alreadyPresent
          ? batchesRef.current.map((batch) =>
              batch.batchId === result.batchId ? optimisticBatch : batch,
            )
          : [optimisticBatch, ...batchesRef.current],
      );
      setCredits((current) =>
        current === null ? null : Math.max(0, current - submittedDraft.count),
      );
    } catch (error) {
      const code =
        error instanceof GenerationRequestError
          ? error.code
          : (normalizeGenerationErrorCode(error) ?? "internal_error");
      if (code === "unauthorized") {
        redirectToLogin(submittedDraft);
        return;
      }
      setSubmitErrorCode(code);
    } finally {
      setIsSubmitting(false);
      setRetryingBatchId(null);
    }
  }

  function handleRetry(batch: WorkspaceBatch) {
    void submitDraft(
      {
        prompt: batch.prompt,
        aspectRatio: batch.aspectRatio,
        count: 1,
        templateId: null,
      },
      batch.batchId,
    );
  }

  const activeCount = batches.filter(
    (batch) => batch.status === "queued" || batch.status === "processing",
  ).length;

  return (
    <main className="bg-canvas flex min-h-0 min-w-0 flex-1 flex-col lg:overflow-hidden">
      <h1 className="sr-only">{copy.workspace.title}</h1>

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[28%_1fr]">
        <section
          aria-label={copy.workspace.promptSection}
          className="border-border bg-surface min-w-0 border-b lg:min-h-0 lg:overflow-y-auto lg:border-r lg:border-b-0"
        >
          <PromptPanel
            credits={credits}
            isAuthenticated={isAuthenticated}
            locale={locale}
            copy={copy}
            templates={templates}
            draft={draft}
            onDraftChange={setDraft}
            onSubmit={(nextDraft) => void submitDraft(nextDraft)}
            isSubmitting={isSubmitting}
            submitErrorCode={submitErrorCode}
            showCredits={false}
          />
        </section>

        <div className="flex min-h-0 min-w-0 flex-col">
          <div
            aria-label={copy.workspace.statusAria}
            aria-live="polite"
            className="border-border bg-surface flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 lg:px-5"
          >
            <span className="text-sm font-medium">
              {isAuthenticated
                ? copy.prompt.credits.replace("{credits}", String(credits ?? 0))
                : copy.prompt.signInCredits}
            </span>
            <span className="text-muted text-xs">
              {copy.workspace.activeCount.replace("{count}", String(activeCount))}
            </span>
          </div>

          <div className="min-h-0 flex-1 px-4 py-5 lg:overflow-y-auto lg:px-6">
            {pollError ? (
              <p className="text-muted mb-4 text-xs" role="status">
                {copy.workspace.pollError}
              </p>
            ) : null}

            <section aria-labelledby="current-jobs-heading">
              <h2 id="current-jobs-heading" className="text-base font-semibold">
                {copy.batches.heading}
              </h2>

              {batches.length === 0 ? (
                <p className="text-muted mt-2 text-sm">{copy.batches.empty}</p>
              ) : (
                <div className="mt-3 flex flex-col gap-6">
                  {batches.map((batch, batchIndex) => (
                    <div
                      key={batch.batchId}
                      className="border-border border-b pb-6 last:border-b-0 last:pb-0"
                    >
                      <div className="mb-3 flex min-w-0 flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-foreground line-clamp-2 text-sm font-medium break-words">
                            {batch.prompt}
                          </p>
                          <BatchNotice batch={batch} copy={copy} />
                        </div>
                        <div className="text-muted flex shrink-0 items-center gap-2 text-xs">
                          {batch.status === "queued" || batch.status === "processing" ? (
                            <LoaderCircle
                              aria-hidden="true"
                              size={14}
                              className="motion-safe:animate-spin"
                            />
                          ) : null}
                          <span>
                            {copy.batches.imageCount.replace(
                              "{count}",
                              String(batch.requestedCount),
                            )}
                          </span>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                        {batch.items.map((item, itemIndex) => (
                          <GenerationResultCard
                            key={item.itemId}
                            locale={locale}
                            copy={copy}
                            prompt={batch.prompt}
                            status={item.status}
                            workId={item.workId}
                            errorCode={item.errorCode}
                            createdAt={batch.createdAt}
                            showPrompt={false}
                            priority={batchIndex === 0 && itemIndex === 0}
                            onRetry={
                              item.status === "failed" ? () => handleRetry(batch) : undefined
                            }
                            isRetrying={retryingBatchId === batch.batchId}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {batches
                .filter((batch) => batch.status === "queued" || batch.status === "processing")
                .map((batch) => (
                  <BatchPoller
                    key={batch.batchId}
                    batch={batch}
                    onUpdate={applyBatchUpdate}
                    onError={() => setPollError(true)}
                  />
                ))}
            </section>

            <section aria-labelledby="recent-works-heading" className="mt-8">
              <h2 id="recent-works-heading" className="text-base font-semibold">
                {copy.recent.heading}
              </h2>

              {recentWorks.length === 0 ? (
                <div className="border-border mt-3 flex items-center gap-3 border-t py-5">
                  <span className="border-border bg-surface inline-flex size-11 shrink-0 items-center justify-center rounded-md border">
                    <ImageIcon aria-hidden="true" size={18} />
                  </span>
                  <div>
                    <p className="text-sm font-medium">{copy.recent.emptyTitle}</p>
                    <p className="text-muted mt-0.5 text-xs leading-5">{copy.recent.emptyBody}</p>
                  </div>
                </div>
              ) : (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {recentWorks.map((work, index) => (
                    <GenerationResultCard
                      key={work.id}
                      locale={locale}
                      copy={copy}
                      prompt={work.prompt}
                      status="succeeded"
                      workId={work.id}
                      createdAt={work.createdAt}
                      priority={batches.length === 0 && index === 0}
                    />
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>

      <div className="hidden lg:block">
        <TemplateStrip
          templates={templates}
          locale={locale}
          selectedTemplateId={draft.templateId}
          onSelect={(template) =>
            setDraft((current) => ({
              ...current,
              templateId: template.id,
              aspectRatio: template.defaultRatio,
            }))
          }
          copy={copy}
        />
      </div>
    </main>
  );
}
