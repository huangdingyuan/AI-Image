import type { SupportedLocale } from "@/config/product";
import enMessages from "../../../messages/en.json";
import zhCNMessages from "../../../messages/zh-CN.json";

type WidenStrings<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : { [Key in keyof T]: WidenStrings<T[Key]> };

export type AppMessages = WidenStrings<typeof zhCNMessages>;

const catalogs: Record<SupportedLocale, AppMessages> = {
  "zh-CN": zhCNMessages,
  en: enMessages,
};

export function getAppMessages(locale: SupportedLocale): AppMessages {
  return catalogs[locale];
}
