import { ArrowLeft } from "lucide-react";
import type { SupportedLocale } from "@/config/product";
import { getLegalDocument } from "@/content/legal";

export function LegalDocumentView({
  locale,
  kind,
}: {
  locale: SupportedLocale;
  kind: "terms" | "privacy";
}) {
  const document = getLegalDocument(locale, kind);
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 lg:py-10">
      <div className="border-border border-b pb-7">
        <a
          href={`/${locale}`}
          className="text-muted hover:text-foreground inline-flex min-h-11 items-center gap-2 text-sm font-medium transition-colors"
        >
          <ArrowLeft aria-hidden="true" size={16} />
          {document.backToApp}
        </a>
        <h1 className="mt-3 text-3xl font-semibold">{document.title}</h1>
        <p className="text-muted mt-2 text-sm">
          {document.updatedLabel}: {document.updated}
        </p>
        <p className="mt-5 max-w-3xl text-base leading-7">{document.summary}</p>
      </div>

      <article className="divide-border divide-y">
        {document.sections.map((section) => (
          <section key={section.heading} className="py-7">
            <h2 className="text-lg font-semibold">{section.heading}</h2>
            {section.paragraphs?.map((paragraph) => (
              <p key={paragraph} className="text-muted mt-3 text-sm leading-7">
                {paragraph}
              </p>
            ))}
            {section.bullets ? (
              <ul className="text-muted mt-3 list-disc space-y-2 pl-5 text-sm leading-7">
                {section.bullets.map((bullet) => (
                  <li key={bullet}>{bullet}</li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}
      </article>

      <footer className="border-border flex flex-wrap items-center gap-x-6 gap-y-2 border-t pt-5 text-sm">
        <a
          href={`/${locale}/privacy`}
          aria-current={kind === "privacy" ? "page" : undefined}
          className="text-foreground inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline"
        >
          {document.privacyLink}
        </a>
        <a
          href={`/${locale}/terms`}
          aria-current={kind === "terms" ? "page" : undefined}
          className="text-foreground inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline"
        >
          {document.termsLink}
        </a>
      </footer>
    </main>
  );
}
