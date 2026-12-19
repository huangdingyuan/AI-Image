import { ArrowUpRight, LayoutTemplate } from "lucide-react";
import Image from "next/image";
import type { SupportedLocale } from "@/config/product";
import { getAppMessages } from "@/features/i18n/messages";
import type { TemplateView } from "@/features/templates/types";

export type TemplateGalleryProps = {
  locale: SupportedLocale;
  templates: TemplateView[];
};

export function TemplateGallery({ locale, templates }: TemplateGalleryProps) {
  const copy = getAppMessages(locale);

  return (
    <div className="flex flex-col gap-6">
      <div className="border-border border-b pb-5">
        <h1 className="text-2xl font-semibold">{copy.TemplatesPage.title}</h1>
        <p className="text-muted mt-2 max-w-2xl text-sm leading-6">
          {copy.TemplatesPage.description}
        </p>
      </div>

      {templates.length === 0 ? (
        <div className="border-border flex min-h-64 flex-col items-center justify-center gap-3 border-y py-10 text-center">
          <span className="border-border bg-surface inline-flex size-12 items-center justify-center rounded-md border">
            <LayoutTemplate aria-hidden="true" size={20} />
          </span>
          <div>
            <p className="font-medium">{copy.TemplatesPage.emptyTitle}</p>
            <p className="text-muted mt-1 text-sm">{copy.TemplatesPage.emptyBody}</p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-x-4 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {templates.map((template) => {
            const title = locale === "en" ? template.titleEn : template.titleZh;
            const description = locale === "en" ? template.descriptionEn : template.descriptionZh;
            return (
              <article key={template.id} className="flex min-w-0 flex-col">
                <div className="border-border bg-surface relative aspect-[4/3] overflow-hidden rounded-lg border">
                  <Image
                    src={`/api/templates/${template.slug}/cover`}
                    alt={copy.TemplatesPage.coverAlt.replace("{name}", title)}
                    fill
                    unoptimized
                    sizes="(min-width: 1024px) 30vw, (min-width: 640px) 46vw, 92vw"
                    className="object-cover"
                  />
                </div>
                <div className="flex flex-1 flex-col pt-3">
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="text-base font-semibold break-words">{title}</h2>
                    <span className="border-border text-muted shrink-0 rounded border px-1.5 py-0.5 text-[11px] leading-none">
                      {template.defaultRatio}
                    </span>
                  </div>
                  <p className="text-muted mt-2 text-sm leading-6">{description}</p>
                  <a
                    href={`/${locale}?template=${encodeURIComponent(template.slug)}`}
                    className="border-border hover:bg-canvas mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded-md border px-4 text-sm font-medium transition-colors"
                  >
                    <ArrowUpRight aria-hidden="true" size={16} />
                    <span>{copy.TemplatesPage.useTemplate}</span>
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
