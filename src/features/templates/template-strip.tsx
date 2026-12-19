"use client";

import { Check, LayoutTemplate } from "lucide-react";
import type { SupportedLocale } from "@/config/product";
import type { WorkspaceMessages } from "@/features/generation/messages";
import type { TemplateView } from "./types";

const RATIO_FRAME_CLASS = {
  "1:1": "size-12",
  "3:4": "h-14 w-10",
  "4:3": "h-10 w-14",
  "16:9": "h-8 w-14",
  "9:16": "h-14 w-8",
} as const;

export type TemplateStripProps = {
  templates: TemplateView[];
  locale: SupportedLocale;
  selectedTemplateId: string | null;
  onSelect: (template: TemplateView) => void;
  copy: WorkspaceMessages;
};

export function TemplateStrip({
  templates,
  locale,
  selectedTemplateId,
  onSelect,
  copy,
}: TemplateStripProps) {
  return (
    <section
      aria-labelledby="template-strip-heading"
      className="border-border bg-surface flex h-36 shrink-0 border-t"
    >
      <div className="border-border flex w-48 shrink-0 flex-col justify-center border-r px-4">
        <p id="template-strip-heading" className="text-sm font-semibold">
          {copy.templates.heading}
        </p>
        <p className="text-muted mt-1 text-xs leading-5">
          {copy.templates.count.replace("{count}", String(templates.length))}
        </p>
      </div>

      {templates.length === 0 ? (
        <div className="text-muted flex min-w-0 flex-1 items-center gap-2 px-5 text-sm">
          <LayoutTemplate aria-hidden="true" size={17} />
          <span>{copy.templates.empty}</span>
        </div>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-3 overflow-x-auto px-4 py-3">
          {templates.map((template) => {
            const title = locale === "en" ? template.titleEn : template.titleZh;
            const description = locale === "en" ? template.descriptionEn : template.descriptionZh;
            const selected = template.id === selectedTemplateId;

            return (
              <button
                key={template.id}
                type="button"
                aria-label={copy.templates.use.replace("{name}", title)}
                aria-pressed={selected}
                onClick={() => onSelect(template)}
                className={`bg-canvas flex h-24 max-w-72 min-w-56 shrink-0 items-center gap-3 rounded-lg border px-3 text-left transition-colors ${
                  selected ? "border-accent bg-surface" : "border-border hover:border-foreground"
                }`}
              >
                <span
                  className="inline-flex size-14 shrink-0 items-center justify-center"
                  aria-hidden="true"
                >
                  <span
                    className={`border-border bg-surface inline-flex items-center justify-center rounded-md border ${RATIO_FRAME_CLASS[template.defaultRatio]}`}
                  >
                    {selected ? (
                      <Check size={16} className="text-accent" />
                    ) : (
                      <LayoutTemplate size={16} />
                    )}
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold">{title}</span>
                    <span className="border-border text-muted shrink-0 rounded border px-1.5 py-0.5 text-[10px] leading-none">
                      {template.defaultRatio}
                    </span>
                  </span>
                  <span className="text-muted mt-1 line-clamp-2 text-xs leading-4">
                    {description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
