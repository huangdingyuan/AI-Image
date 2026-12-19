import { hasLocale } from "next-intl";
import { notFound } from "next/navigation";
import { LoginForm } from "@/components/auth/login-form";
import { routing } from "@/i18n/routing";
import { safeReturnPath } from "@/lib/return-path";

type LoginPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ returnTo?: string | string[] }>;
};

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function LoginPage({ params, searchParams }: LoginPageProps) {
  const { locale: candidate } = await params;
  if (!hasLocale(routing.locales, candidate)) notFound();
  const query = await searchParams;
  return (
    <LoginForm locale={candidate} returnTo={safeReturnPath(first(query.returnTo), candidate)} />
  );
}
