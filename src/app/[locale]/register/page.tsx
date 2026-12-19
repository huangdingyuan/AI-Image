import { hasLocale } from "next-intl";
import { notFound } from "next/navigation";
import { RegisterForm } from "@/components/auth/register-form";
import { routing } from "@/i18n/routing";
import { safeReturnPath } from "@/lib/return-path";

type RegisterPageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ returnTo?: string | string[] }>;
};

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function RegisterPage({ params, searchParams }: RegisterPageProps) {
  const { locale: candidate } = await params;
  if (!hasLocale(routing.locales, candidate)) notFound();
  const query = await searchParams;
  return (
    <RegisterForm locale={candidate} returnTo={safeReturnPath(first(query.returnTo), candidate)} />
  );
}
