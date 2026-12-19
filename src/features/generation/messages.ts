import type { SupportedLocale } from "@/config/product";
import enMessages from "../../../messages/en.json";
import zhCNMessages from "../../../messages/zh-CN.json";

type Stringify<T> = {
  [Key in keyof T]: T[Key] extends string ? string : Stringify<T[Key]>;
};

export type WorkspaceMessages = Stringify<typeof zhCNMessages.Workspace>;

const workspaceMessages: Record<SupportedLocale, WorkspaceMessages> = {
  "zh-CN": zhCNMessages.Workspace as WorkspaceMessages,
  en: enMessages.Workspace as WorkspaceMessages,
};

export function getWorkspaceMessages(locale: SupportedLocale): WorkspaceMessages {
  return workspaceMessages[locale];
}
