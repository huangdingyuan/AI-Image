import { defineRouting } from "next-intl/routing";
import { SUPPORTED_LOCALES } from "@/config/product";

export const routing = defineRouting({
  locales: SUPPORTED_LOCALES,
  defaultLocale: "zh-CN",
  localePrefix: "always",
});
