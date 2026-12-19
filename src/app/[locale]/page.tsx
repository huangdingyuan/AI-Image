import { hasLocale } from "next-intl";
import { notFound } from "next/navigation";
import type { AspectRatio } from "@/config/product";
import { WorkspaceShell } from "@/components/workspace/workspace-shell";
import { routing } from "@/i18n/routing";
import { getSession } from "@/server/auth/guards";
import { listEnabledTemplates } from "@/server/templates/service";
import { getWorkspaceHydrationForUser } from "@/server/workspace/queries";

type HomePageProps = {
  params: Promise<{ locale: string }>;
};

export default async function HomePage({ params }: HomePageProps) {
  const { locale: candidate } = await params;
  if (!hasLocale(routing.locales, candidate)) notFound();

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
    coverKey: template.coverKey,
    sortOrder: template.sortOrder,
  }));

  return (
    <WorkspaceShell
      locale={candidate}
      isAuthenticated={currentUser !== null}
      credits={hydration?.credits ?? null}
      templates={templates}
      initialBatches={hydration?.activeBatches ?? []}
      recentWorks={hydration?.recentWorks ?? []}
    />
  );
}
