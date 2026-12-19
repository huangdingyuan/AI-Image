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
          <div className="flex min-h-screen flex-col lg:h-dvh lg:overflow-hidden">
            <header className="border-border bg-surface shrink-0 border-b">
              <div className="mx-auto flex w-full max-w-7xl flex-col gap-2 px-4 py-2 lg:flex-row lg:flex-wrap lg:items-center lg:gap-x-5 lg:gap-y-3 lg:py-3">
                <div className="flex w-full min-w-0 items-center justify-between gap-3 lg:w-auto lg:justify-start">
                  <Link
                    href="/"
                    className="inline-flex min-h-11 shrink-0 items-center gap-2 text-sm font-semibold"
                  >
                    <Images aria-hidden="true" size={18} strokeWidth={2} className="text-accent" />
                    <span>{t("brand")}</span>
                  </Link>

                  <div className="lg:hidden">
                    <LocaleSwitcher
                      currentLocale={locale}
                      ariaLabel={t("language")}
                      zhCNLabel={t("chinese")}
                      enLabel={t("english")}
                    />
                  </div>
                </div>

                <nav
                  aria-label={t("ariaLabel")}
                  className="no-scrollbar flex w-full min-w-0 items-center gap-0.5 overflow-x-auto lg:w-auto lg:flex-wrap lg:gap-1 lg:overflow-visible"
                >
                  {navigationItems.map(({ href, label, Icon }) => (
                    <Link
                      key={href}
                      href={href}
                      className="text-muted hover:bg-canvas hover:text-foreground inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium whitespace-nowrap transition-colors lg:px-2.5 lg:text-sm"
                    >
                      <Icon aria-hidden="true" size={16} strokeWidth={1.8} />
                      <span>{label}</span>
                    </Link>
                  ))}
                  {currentUser?.role === "admin" ? (
                    <Link
                      href="/admin"
                      className="text-muted hover:bg-canvas hover:text-foreground inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium whitespace-nowrap transition-colors lg:px-2.5 lg:text-sm"
                    >
                      <Shield aria-hidden="true" size={16} strokeWidth={1.8} />
                      <span>{t("admin")}</span>
                    </Link>
                  ) : null}
                </nav>

                <div className="flex min-w-0 flex-wrap items-center gap-2 self-end lg:ml-auto lg:flex-nowrap lg:self-auto">
                  <div className="hidden lg:block">
                    <LocaleSwitcher
                      currentLocale={locale}
                      ariaLabel={t("language")}
                      zhCNLabel={t("chinese")}
                      enLabel={t("english")}
                    />
                  </div>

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
                        className="text-muted hover:bg-canvas hover:text-foreground inline-flex min-h-11 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium whitespace-nowrap transition-colors"
                      >
                        <LogIn aria-hidden="true" size={16} strokeWidth={1.8} />
                        <span>{t("login")}</span>
                      </Link>
                      <Link
                        href="/register"
                        className="bg-foreground hover:bg-accent hover:text-foreground inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm font-medium whitespace-nowrap text-white transition-colors"
                      >
                        <UserPlus aria-hidden="true" size={16} strokeWidth={1.8} />
                        <span>{t("register")}</span>
                      </Link>
                    </div>
                  )}
                </div>
              </div>
            </header>

            <div
              data-locale-content="true"
              className="flex min-h-0 flex-1 flex-col lg:overflow-y-auto"
            >
              {children}
            </div>
          </div>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
