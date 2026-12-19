import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import enMessages from "../../messages/en.json";
import zhCNMessages from "../../messages/zh-CN.json";
import { routing } from "./routing";

const catalogs = {
  "zh-CN": zhCNMessages,
  en: enMessages,
};

export function resolveLocale(candidate: unknown) {
  return hasLocale(routing.locales, candidate) ? candidate : routing.defaultLocale;
}

export default getRequestConfig(async ({ requestLocale }) => {
  const locale = resolveLocale(await requestLocale);

  return {
    locale,
    messages: catalogs[locale],
  };
});
