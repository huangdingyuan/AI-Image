"use client";

import { Link, usePathname } from "@/i18n/navigation";
import type { SupportedLocale } from "@/config/product";

type LocaleSwitcherProps = {
  currentLocale: SupportedLocale;
  ariaLabel: string;
  zhCNLabel: string;
  enLabel: string;
};

export function LocaleSwitcher({
  currentLocale,
  ariaLabel,
  zhCNLabel,
  enLabel,
}: LocaleSwitcherProps) {
  const pathname = usePathname();
  const options: Array<{ locale: SupportedLocale; label: string }> = [
    { locale: "zh-CN", label: zhCNLabel },
    { locale: "en", label: enLabel },
  ];

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="border-border bg-surface inline-flex items-center rounded-md border p-0.5"
    >
      {options.map((option) => {
        const isCurrent = option.locale === currentLocale;

        return (
          <Link
            key={option.locale}
            href={pathname}
            locale={option.locale}
            aria-current={isCurrent ? "true" : undefined}
            className={`inline-flex min-h-11 items-center justify-center rounded-[4px] px-3 text-xs font-medium transition-colors ${
              isCurrent
                ? "bg-foreground text-white"
                : "text-muted hover:bg-canvas hover:text-foreground"
            }`}
          >
            {option.label}
          </Link>
        );
      })}
    </div>
  );
}
