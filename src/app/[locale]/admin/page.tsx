import { hasLocale } from "next-intl";
import { notFound, redirect } from "next/navigation";
import { AdminConsole } from "@/components/admin/admin-console";
import { routing } from "@/i18n/routing";
import { getSession, requireAdmin } from "@/server/auth/guards";

type AdminPageProps = {
  params: Promise<{ locale: string }>;
};

export const dynamic = "force-dynamic";

export default async function AdminPage({ params }: AdminPageProps) {
  const { locale: candidate } = await params;
  if (!hasLocale(routing.locales, candidate)) notFound();

  const session = await getSession();
  const currentUser = session?.user && !session.user.disabledAt ? session.user : null;
  if (!currentUser) {
    redirect(`/${candidate}/login?returnTo=${encodeURIComponent(`/${candidate}/admin`)}`);
  }
  if (currentUser.role !== "admin") notFound();

  try {
    await requireAdmin();
  } catch {
    notFound();
  }

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:py-8">
      <AdminConsole locale={candidate} />
    </main>
  );
}
