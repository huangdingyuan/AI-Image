"use client";

import { AlertCircle, LoaderCircle, RotateCcw } from "lucide-react";
import { usePathname } from "next/navigation";
import type { SupportedLocale } from "@/config/product";
import { getAppMessages } from "@/features/i18n/messages";

function localeFromPathname(pathname: string): SupportedLocale {
  return pathname === "/en" || pathname.startsWith("/en/") ? "en" : "zh-CN";
}

export function RouteLoading() {
  const pathname = usePathname();
  const copy = getAppMessages(localeFromPathname(pathname));
  return (
    <main className="flex min-h-72 flex-1 items-center justify-center gap-2 px-4 py-12">
      <LoaderCircle aria-hidden="true" size={18} className="motion-safe:animate-spin" />
      <span role="status" className="text-sm">
        {copy.Common.loading}
      </span>
    </main>
  );
}

export function RouteError({ reset }: { reset: () => void }) {
  const pathname = usePathname();
  const copy = getAppMessages(localeFromPathname(pathname));
  return (
    <main className="flex min-h-72 flex-1 flex-col items-center justify-center gap-4 px-4 py-12 text-center">
      <AlertCircle aria-hidden="true" size={22} className="text-accent" />
      <p role="alert" className="text-sm">
        {copy.Common.loadError}
      </p>
      <button
        type="button"
        onClick={reset}
        className="border-border bg-surface hover:bg-canvas inline-flex min-h-11 items-center gap-2 rounded-md border px-4 text-sm font-medium transition-colors"
      >
        <RotateCcw aria-hidden="true" size={15} />
        {copy.Common.retry}
      </button>
    </main>
  );
}
