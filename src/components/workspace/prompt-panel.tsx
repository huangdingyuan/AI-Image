"use client";

import { LoaderCircle, Minus, Plus, RotateCcw, Sparkles } from "lucide-react";
import { useState } from "react";
import {
  ALLOWED_ASPECT_RATIOS,
  PRODUCT_RULES,
  type AspectRatio,
  type SupportedLocale,
} from "@/config/product";
import { getWorkspaceMessages, type WorkspaceMessages } from "@/features/generation/messages";
import {
  composeGenerationPrompt,
  DEFAULT_GENERATION_DRAFT,
  type GenerationDraft,
  type GenerationUiErrorCode,
} from "@/features/generation/schema";
import type { TemplateView } from "@/features/templates/types";

export type PromptPanelProps = {
  credits: number | null;
  isAuthenticated: boolean;
  onSubmit: (draft: GenerationDraft) => void | Promise<void>;
  initialDraft?: Partial<GenerationDraft>;
  draft?: GenerationDraft;
  onDraftChange?: (draft: GenerationDraft) => void;
  templates?: TemplateView[];
  locale?: SupportedLocale;
  copy?: WorkspaceMessages;
  isSubmitting?: boolean;
  submitErrorCode?: GenerationUiErrorCode | null;
  showCredits?: boolean;
};

export function PromptPanel({
  credits,
  isAuthenticated,
  onSubmit,
  initialDraft,
  draft,
  onDraftChange,
  templates = [],
  locale = "zh-CN",
  copy = getWorkspaceMessages(locale),
  isSubmitting = false,
  submitErrorCode = null,
  showCredits = true,
}: PromptPanelProps) {
  const [internalDraft, setInternalDraft] = useState<GenerationDraft>({
    ...DEFAULT_GENERATION_DRAFT,
    ...initialDraft,
  });
  const currentDraft = draft ?? internalDraft;
  const selectedTemplate =
    templates.find((template) => template.id === currentDraft.templateId) ?? null;
  const effectivePromptLength = composeGenerationPrompt(currentDraft, selectedTemplate).length;
  const promptTooLong = effectivePromptLength > PRODUCT_RULES.maxPromptLength;
  const canSubmit = currentDraft.prompt.trim().length > 0 && !promptTooLong && !isSubmitting;

  function updateDraft(changes: Partial<GenerationDraft>) {
    const nextDraft = { ...currentDraft, ...changes };
    if (!draft) setInternalDraft(nextDraft);
    onDraftChange?.(nextDraft);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;

    void onSubmit({
      ...currentDraft,
      prompt: currentDraft.prompt.trim(),
    });
  }

  function handleTemplateChange(templateId: string) {
    const template = templates.find((candidate) => candidate.id === templateId);
    updateDraft({
      templateId: template?.id ?? null,
      ...(template ? { aspectRatio: template.defaultRatio as AspectRatio } : {}),
    });
  }

  const submitErrorMessage = submitErrorCode
    ? (copy.errors[submitErrorCode] ?? copy.errors.internal_error)
    : null;

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5 p-4 sm:p-5">
      <div>
        <label htmlFor="generation-prompt" className="text-sm font-medium">
          {copy.prompt.label}
        </label>
        <textarea
          id="generation-prompt"
          value={currentDraft.prompt}
          onChange={(event) => updateDraft({ prompt: event.target.value })}
          maxLength={PRODUCT_RULES.maxPromptLength}
          rows={7}
          placeholder={copy.prompt.placeholder}
          disabled={isSubmitting}
          className="border-border bg-surface focus:border-accent mt-2 min-h-40 w-full resize-y rounded-md border px-3 py-2.5 text-sm leading-6 transition-colors outline-none"
        />
        <div className="mt-1.5 flex items-center justify-between gap-3 text-xs">
          {showCredits ? (
            <span className="text-muted">
              {isAuthenticated
                ? copy.prompt.credits.replace("{credits}", String(credits ?? 0))
                : copy.prompt.signInCredits}
            </span>
          ) : (
            <span />
          )}
          <span
            className={`tabular-nums ${promptTooLong ? "text-accent" : "text-muted"}`}
            aria-live="polite"
          >
            {copy.prompt.characterCount.replace("{count}", String(effectivePromptLength))}
          </span>
        </div>
        {promptTooLong ? (
          <p className="text-accent mt-2 text-xs" role="alert">
            {copy.prompt.prefixOverflow}
          </p>
        ) : null}
      </div>

      {templates.length > 0 ? (
        <div>
          <label htmlFor="generation-template" className="text-sm font-medium">
            {copy.prompt.templateLabel}
          </label>
          <select
            id="generation-template"
            value={currentDraft.templateId ?? ""}
            disabled={isSubmitting}
            onChange={(event) => handleTemplateChange(event.target.value)}
            className="border-border bg-surface focus:border-accent mt-2 min-h-11 w-full rounded-md border px-3 text-sm outline-none"
          >
            <option value="">{copy.prompt.noTemplate}</option>
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {locale === "en" ? template.titleEn : template.titleZh}
              </option>
            ))}
          </select>
          {selectedTemplate ? (
            <p className="text-muted mt-1.5 text-xs">{copy.prompt.prefixApplied}</p>
          ) : null}
        </div>
      ) : null}

      <fieldset>
        <legend className="text-sm font-medium">{copy.prompt.aspectRatio}</legend>
        <div className="mt-2 grid grid-cols-5 gap-1.5">
          {ALLOWED_ASPECT_RATIOS.map((ratio) => (
            <button
              key={ratio}
              type="button"
              aria-pressed={currentDraft.aspectRatio === ratio}
              disabled={isSubmitting}
              onClick={() => updateDraft({ aspectRatio: ratio })}
              className={`border-border min-h-11 rounded-md border px-1 text-xs font-medium transition-colors ${
                currentDraft.aspectRatio === ratio
                  ? "border-foreground bg-foreground text-white"
                  : "bg-surface hover:bg-canvas"
              } disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {ratio}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="flex items-center justify-between gap-4">
        <span className="text-sm font-medium">{copy.prompt.count}</span>
        <div className="border-border bg-surface inline-flex items-center rounded-md border p-0.5">
          <button
            type="button"
            aria-label={copy.prompt.decreaseCount}
            disabled={currentDraft.count <= 1 || isSubmitting}
            onClick={() => updateDraft({ count: Math.max(1, currentDraft.count - 1) })}
            className="hover:bg-canvas inline-flex size-11 items-center justify-center rounded-[4px] transition-colors disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Minus aria-hidden="true" size={16} />
          </button>
          <span className="w-8 text-center text-sm font-semibold tabular-nums">
            {currentDraft.count}
          </span>
          <button
            type="button"
            aria-label={copy.prompt.increaseCount}
            disabled={currentDraft.count >= PRODUCT_RULES.maxImagesPerBatch || isSubmitting}
            onClick={() =>
              updateDraft({
                count: Math.min(PRODUCT_RULES.maxImagesPerBatch, currentDraft.count + 1),
              })
            }
            className="hover:bg-canvas inline-flex size-11 items-center justify-center rounded-[4px] transition-colors disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Plus aria-hidden="true" size={16} />
          </button>
        </div>
      </div>

      {!isAuthenticated ? (
        <p className="text-muted text-xs leading-5">{copy.prompt.unauthHint}</p>
      ) : null}

      {submitErrorMessage ? (
        <p
          role="alert"
          className="border-accent bg-surface text-foreground rounded-md border-l-2 px-3 py-2 text-xs leading-5"
        >
          {submitErrorMessage}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={!canSubmit}
        className="bg-accent text-foreground hover:bg-foreground inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
      >
        {isSubmitting ? (
          <LoaderCircle aria-hidden="true" size={17} className="motion-safe:animate-spin" />
        ) : submitErrorCode ? (
          <RotateCcw aria-hidden="true" size={17} />
        ) : (
          <Sparkles aria-hidden="true" size={17} />
        )}
        <span>
          {isSubmitting
            ? copy.prompt.generating
            : submitErrorCode
              ? copy.prompt.retrySubmit
              : copy.prompt.generate}
        </span>
      </button>
    </form>
  );
}
