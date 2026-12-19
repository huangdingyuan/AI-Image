import { hasLocale } from "next-intl";
import { notFound } from "next/navigation";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { routing } from "@/i18n/routing";

type ResetPasswordPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ token?: string | string[]; error?: string | string[] }>;
};

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ResetPasswordPage({ params, searchParams }: ResetPasswordPageProps) {
  const { locale: candidate } = await params;
  if (!hasLocale(routing.locales, candidate)) notFound();
  const query = await searchParams;
  const token = first(query.token)?.trim() || null;
  const invalidLink = Boolean(first(query.error)) || !token;
  return <ResetPasswordForm locale={candidate} token={token} invalidLink={invalidLink} />;
}
