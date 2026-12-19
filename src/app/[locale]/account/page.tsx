import { BadgeCheck, CircleDollarSign, Clock3 } from "lucide-react";
import { hasLocale } from "next-intl";
import { notFound, redirect } from "next/navigation";
import { AccountSettings } from "@/components/auth/account-settings";
import { getLegalDocument } from "@/content/legal";
import { getAppMessages } from "@/features/i18n/messages";
import { routing } from "@/i18n/routing";
import { getAccountOverview, isRecentAuthentication } from "@/server/account/service";
import { getSession } from "@/server/auth/guards";

type AccountPageProps = {
  params: Promise<{ locale: string }>;
};

function formatDate(value: string | Date, locale: "zh-CN" | "en") {
  const date = value instanceof Date ? value : new Date(value);
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function ledgerTypeLabel(
  type: string,
  labels: ReturnType<typeof getAppMessages>["AccountPage"]["credits"]["types"],
) {
  if (type === "welcome_grant") return labels.welcome_grant;
  if (type === "generation_consume") return labels.generation_consume;
  if (type === "generation_refund") return labels.generation_refund;
  return labels.admin_adjust;
}

export default async function AccountPage({ params }: AccountPageProps) {
  const { locale: candidate } = await params;
  if (!hasLocale(routing.locales, candidate)) notFound();

  const session = await getSession();
  const currentUser = session?.user && !session.user.disabledAt ? session.user : null;
  if (!currentUser || !session) {
    redirect(`/${candidate}/login?returnTo=${encodeURIComponent(`/${candidate}/account`)}`);
  }

  const overview = await getAccountOverview(currentUser.id);
  const createdAt =
    session.session.createdAt instanceof Date
      ? session.session.createdAt
      : new Date(session.session.createdAt);
  const sessionFresh = isRecentAuthentication(createdAt);
  const copy = getAppMessages(candidate);
  const privacyDocument = getLegalDocument(candidate, "privacy");
  const termsDocument = getLegalDocument(candidate, "terms");

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 lg:py-8">
      <div className="border-border border-b pb-6">
        <h1 className="text-2xl font-semibold">{copy.AccountPage.title}</h1>
        <p className="text-muted mt-2 max-w-2xl text-sm leading-6">
          {copy.AccountPage.description}
        </p>
      </div>

      <section className="border-border border-b py-7" aria-labelledby="profile-heading">
        <h2 id="profile-heading" className="text-lg font-semibold">
          {copy.AccountPage.profile.heading}
        </h2>
        <dl className="mt-4 grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-3">
          <div>
            <dt className="text-muted text-xs">{copy.AccountPage.profile.name}</dt>
            <dd className="mt-1 text-sm font-medium">{overview.user.name}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-muted text-xs">{copy.AccountPage.profile.email}</dt>
            <dd className="mt-1 truncate text-sm font-medium" title={overview.user.email}>
              {overview.user.email}
            </dd>
          </div>
          <div>
            <dt className="text-muted text-xs">{copy.AccountPage.profile.status}</dt>
            <dd className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium">
              <BadgeCheck aria-hidden="true" size={16} className="text-accent" />
              {overview.user.emailVerified
                ? copy.AccountPage.profile.verified
                : copy.AccountPage.profile.pending}
            </dd>
          </div>
        </dl>
        <p className="text-muted mt-4 inline-flex items-center gap-1.5 text-xs">
          <Clock3 aria-hidden="true" size={14} />
          {copy.AccountPage.profile.memberSince} · {formatDate(overview.user.createdAt, candidate)}
        </p>
      </section>

      <section className="border-border border-b py-7" aria-labelledby="credits-heading">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="credits-heading" className="text-lg font-semibold">
              {copy.AccountPage.credits.heading}
            </h2>
            <p className="text-muted mt-1 text-sm">{copy.AccountPage.credits.balance}</p>
          </div>
          <p className="inline-flex items-center gap-2 text-2xl font-semibold tabular-nums">
            <CircleDollarSign aria-hidden="true" size={22} className="text-accent" />
            {copy.AccountPage.credits.amount.replace("{credits}", String(overview.credits))}
          </p>
        </div>

        <div className="mt-5">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h3 className="text-sm font-semibold">{copy.AccountPage.credits.ledgerHeading}</h3>
            <p className="text-muted max-w-xl text-xs leading-5">
              {copy.AccountPage.credits.ledgerNote}
            </p>
          </div>

          {overview.ledger.length === 0 ? (
            <p className="text-muted mt-4 text-sm">{copy.AccountPage.credits.empty}</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[560px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-border text-muted border-y text-xs">
                    <th scope="col" className="py-3 pr-4 font-medium">
                      {copy.AccountPage.credits.type}
                    </th>
                    <th scope="col" className="py-3 pr-4 text-right font-medium">
                      {copy.AccountPage.credits.change}
                    </th>
                    <th scope="col" className="py-3 pr-4 text-right font-medium">
                      {copy.AccountPage.credits.balanceAfter}
                    </th>
                    <th scope="col" className="py-3 font-medium">
                      {copy.AccountPage.credits.date}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {overview.ledger.map((entry) => (
                    <tr key={entry.id} className="border-border border-b">
                      <td className="py-3 pr-4">
                        {ledgerTypeLabel(entry.type, copy.AccountPage.credits.types)}
                      </td>
                      <td className="py-3 pr-4 text-right font-medium tabular-nums">
                        {entry.amount > 0 ? `+${entry.amount}` : entry.amount}
                      </td>
                      <td className="py-3 pr-4 text-right tabular-nums">{entry.balanceAfter}</td>
                      <td className="text-muted py-3 text-xs">
                        {formatDate(entry.createdAt, candidate)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <AccountSettings locale={candidate} email={overview.user.email} sessionFresh={sessionFresh} />

      <footer className="border-border flex flex-wrap items-center gap-x-6 border-t py-5 text-sm">
        <a
          href={`/${candidate}/privacy`}
          className="text-foreground inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline"
        >
          {privacyDocument.privacyLink}
        </a>
        <a
          href={`/${candidate}/terms`}
          className="text-foreground inline-flex min-h-11 items-center font-medium underline-offset-4 hover:underline"
        >
          {termsDocument.termsLink}
        </a>
      </footer>
    </main>
  );
}
