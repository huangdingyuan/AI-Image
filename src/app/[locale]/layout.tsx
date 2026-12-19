import type { Metadata } from "next";
import { Images, LayoutTemplate, LogIn, Shield, Sparkles, UserPlus, UserRound } from "lucide-react";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { SignOutButton } from "@/components/sign-out-button";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { getSession } from "@/server/auth/guards";
import "../globals.css";

type LocaleLayoutProps = {
  children: ReactNode;
  params: Promise<{ locale: string }>;
};

export async function generateMetadata({ params }: LocaleLayoutProps): Promise<Metadata> {
  const { locale: candidate } = await params;
  if (!hasLocale(routing.locales, candidate)) return {};

  const t = await getTranslations({ locale: candidate, namespace: "Metadata" });

  return {
    title: t("title"),
    description: t("description"),
  };
}

export default async function LocaleLayout({ children, params }: LocaleLayoutProps) {
  const { locale: candidate } = await params;
  if (!hasLocale(routing.locales, candidate)) notFound();

  const locale = candidate;
  const [messages, t, session] = await Promise.all([
    getMessages({ locale }),
    getTranslations({ locale, namespace: "Navigation" }),
    getSession(),
  ]);
  const currentUser = session?.user && !session.user.disabledAt ? session.user : null;

  const navigationItems = [
    { href: "/", label: t("generate"), Icon: Sparkles },
    { href: "/templates", label: t("templates"), Icon: LayoutTemplate },
    { href: "/works", label: t("works"), Icon: Images },
    { href: "/account", label: t("account"), Icon: UserRound },
  ];

  return (
    <html lang={locale}>
      <body className="bg-canvas text-foreground min-h-screen font-sans antialiased">
        <NextIntlClientProvider locale={locale} messages={messages}>
          <div className="flex min-h-screen flex-col">
            <header className="border-border bg-surface border-b">
              <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3">
                <Link
                  href="/"
                  className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight"
                >
                  <Images aria-hidden="true" size={18} strokeWidth={2} className="text-accent" />
                  <span>{t("brand")}</span>
                </Link>

                <nav aria-label={t("ariaLabel")} className="flex flex-wrap items-center gap-1">
                  {navigationItems.map(({ href, label, Icon }) => (
                    <Link
                      key={href}
                      href={href}
                      className="text-muted hover:bg-canvas hover:text-foreground inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors"
                    >
                      <Icon aria-hidden="true" size={16} strokeWidth={1.8} />
                      <span>{label}</span>
                    </Link>
                  ))}
                  {currentUser?.role === "admin" ? (
                    <Link
                      href="/admin"
                      className="text-muted hover:bg-canvas hover:text-foreground inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors"
                    >
                      <Shield aria-hidden="true" size={16} strokeWidth={1.8} />
                      <span>{t("admin")}</span>
                    </Link>
                  ) : null}
                </nav>

                <div className="ml-auto flex flex-wrap items-center gap-2">
                  <LocaleSwitcher
                    currentLocale={locale}
                    ariaLabel={t("language")}
                    zhCNLabel={t("chinese")}
                    enLabel={t("english")}
                  />

                  {currentUser ? (
                    <div className="flex items-center gap-1">
                      <span
                        title={currentUser.email}
                        className="text-muted hidden max-w-44 truncate px-2 text-xs sm:inline"
                      >
                        {currentUser.email}
                      </span>
                      <SignOutButton label={t("signOut")} />
                    </div>
                  ) : (
                    <div className="flex items-center gap-1">
                      <Link
                        href="/login"
                        className="text-muted hover:bg-canvas hover:text-foreground inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors"
                      >
                        <LogIn aria-hidden="true" size={16} strokeWidth={1.8} />
                        <span>{t("login")}</span>
                      </Link>
                      <Link
                        href="/register"
                        className="bg-foreground hover:bg-accent inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium text-white transition-colors"
                      >
                        <UserPlus aria-hidden="true" size={16} strokeWidth={1.8} />
                        <span>{t("register")}</span>
                      </Link>
                    </div>
                  )}
                </div>
              </div>
            </header>

            <div className="flex flex-1 flex-col">{children}</div>
          </div>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
