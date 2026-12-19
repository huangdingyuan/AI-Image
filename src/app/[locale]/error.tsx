"use client";

import { RouteError } from "@/components/route-states";

export default function LocaleError({ reset }: { error: Error; reset: () => void }) {
  return <RouteError reset={reset} />;
}
