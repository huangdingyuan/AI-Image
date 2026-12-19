import { hasLocale } from "next-intl";
import { notFound } from "next/navigation";
import { ALLOWED_ASPECT_RATIOS, PRODUCT_RULES, type AspectRatio } from "@/config/product";
import { WorkspaceShell } from "@/components/workspace/workspace-shell";
import type { GenerationDraft } from "@/features/generation/schema";
import { routing } from "@/i18n/routing";
import { getSession } from "@/server/auth/guards";
import { listEnabledTemplates } from "@/server/templates/service";
import { getWorkspaceHydrationForUser } from "@/server/workspace/queries";

type HomePageProps = {
  params: Promise<{ locale: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function firstQueryValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function HomePage({ params, searchParams }: HomePageProps) {
  const { locale: candidate } = await params;
  if (!hasLocale(routing.locales, candidate)) notFound();
  const query = searchParams ? await searchParams : {};

  const session = await getSession();
  const currentUser = session?.user && !session.user.disabledAt ? session.user : null;
  const [templateRows, hydration] = await Promise.all([
    listEnabledTemplates(),
    currentUser ? getWorkspaceHydrationForUser(currentUser.id) : Promise.resolve(null),
  ]);
  const templates = templateRows.map((template) => ({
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
  const templateSlug = firstQueryValue(query.template);
  const selectedTemplate = templateSlug
    ? templates.find((template) => template.slug === templateSlug)
    : undefined;
  const rawPrompt = firstQueryValue(query.prompt);
  const prompt =
    rawPrompt && rawPrompt.trim().length > 0
      ? rawPrompt.trim().slice(0, PRODUCT_RULES.maxPromptLength)
      : undefined;
  const rawRatio = firstQueryValue(query.aspectRatio);
  const selectedRatio =
    rawRatio && ALLOWED_ASPECT_RATIOS.includes(rawRatio as AspectRatio)
      ? (rawRatio as AspectRatio)
      : undefined;
  const rawCount = Number(firstQueryValue(query.count));
  const count =
    Number.isInteger(rawCount) && rawCount >= 1 && rawCount <= PRODUCT_RULES.maxImagesPerBatch
      ? rawCount
      : undefined;
  const initialDraft: Partial<GenerationDraft> = {
    ...(prompt ? { prompt } : {}),
    ...(selectedRatio ? { aspectRatio: selectedRatio } : {}),
    ...(count ? { count } : {}),
    ...(selectedTemplate
      ? {
          templateId: selectedTemplate.id,
          aspectRatio: selectedTemplate.defaultRatio,
        }
      : {}),
  };

  return (
    <WorkspaceShell
      locale={candidate}
      isAuthenticated={currentUser !== null}
      credits={hydration?.credits ?? null}
      templates={templates}
      initialBatches={hydration?.activeBatches ?? []}
      recentWorks={hydration?.recentWorks ?? []}
      initialDraft={Object.keys(initialDraft).length > 0 ? initialDraft : undefined}
    />
  );
}
