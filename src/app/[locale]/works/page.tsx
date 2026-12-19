import { hasLocale } from "next-intl";
import { notFound, redirect } from "next/navigation";
import { WorksHistory } from "@/components/works/works-history";
import { routing } from "@/i18n/routing";
import { getSession } from "@/server/auth/guards";
import { listWorksForUser } from "@/server/works/service";

type WorksPageProps = {
  params: Promise<{ locale: string }>;
};

export default async function WorksPage({ params }: WorksPageProps) {
  const { locale: candidate } = await params;
  if (!hasLocale(routing.locales, candidate)) notFound();

  const session = await getSession();
  const currentUser = session?.user && !session.user.disabledAt ? session.user : null;
  if (!currentUser) {
    redirect(`/${candidate}/login?returnTo=${encodeURIComponent(`/${candidate}/works`)}`);
  }

  const initialData = await listWorksForUser(currentUser.id);
  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:py-8">
      <WorksHistory locale={candidate} initialData={initialData} />
    </main>
  );
}
