import { hasLocale } from "next-intl";
import { notFound } from "next/navigation";
import { VerifyEmailActions } from "@/components/auth/verify-email-actions";
import { routing } from "@/i18n/routing";
import { safeReturnPath } from "@/lib/return-path";
import { getSession } from "@/server/auth/guards";
import { grantWelcomeCreditsForVerifiedUser } from "@/server/credits/service";

type VerifyEmailPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{
    status?: string | string[];
    error?: string | string[];
    email?: string | string[];
    returnTo?: string | string[];
  }>;
};

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function VerifyEmailPage({ params, searchParams }: VerifyEmailPageProps) {
  const { locale: candidate } = await params;
  if (!hasLocale(routing.locales, candidate)) notFound();
  const [query, session] = await Promise.all([searchParams, getSession()]);
  const currentUser = session?.user && !session.user.disabledAt ? session.user : null;
  const verified = Boolean(currentUser?.emailVerified);
  let credits: number | null = null;

  if (verified && currentUser) {
    try {
      credits = await grantWelcomeCreditsForVerifiedUser(currentUser.id);
    } catch {
      credits = null;
    }
  }

  const status = first(query.status);
  const error = first(query.error);
  const initialEmail = first(query.email) ?? currentUser?.email ?? "";
  const returnTo = safeReturnPath(first(query.returnTo), candidate);
  const mode: "verified" | "pending" | "error" = verified
    ? "verified"
    : error || status === "verified"
      ? "error"
      : "pending";

  return (
    <VerifyEmailActions
      locale={candidate}
      mode={mode}
      initialEmail={initialEmail}
      returnTo={returnTo}
      credits={credits}
    />
  );
}
