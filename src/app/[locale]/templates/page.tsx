import { hasLocale } from "next-intl";
import { notFound } from "next/navigation";
import type { AspectRatio } from "@/config/product";
import { TemplateGallery } from "@/components/templates/template-gallery";
import { routing } from "@/i18n/routing";
import { listEnabledTemplates } from "@/server/templates/service";

type TemplatesPageProps = {
  params: Promise<{ locale: string }>;
};

export const dynamic = "force-dynamic";

export default async function TemplatesPage({ params }: TemplatesPageProps) {
  const { locale: candidate } = await params;
  if (!hasLocale(routing.locales, candidate)) notFound();

  const rows = await listEnabledTemplates();
  const templates = rows.map((template) => ({
    id: template.id,
    slug: template.slug,
    titleZh: template.titleZh,
    titleEn: template.titleEn,
    descriptionZh: template.descriptionZh,
    descriptionEn: template.descriptionEn,
    promptPrefix: template.promptPrefix,
    defaultRatio: template.defaultRatio as AspectRatio,
    sortOrder: template.sortOrder,
  }));

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:py-8">
      <TemplateGallery locale={candidate} templates={templates} />
    </main>
  );
}
