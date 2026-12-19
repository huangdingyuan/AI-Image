import { createTranslator, hasLocale } from "next-intl";
import enMessages from "../../../messages/en.json";
import zhCNMessages from "../../../messages/zh-CN.json";
import { SUPPORTED_LOCALES, type SupportedLocale } from "@/config/product";

const catalogs = {
  "zh-CN": zhCNMessages,
  en: enMessages,
} as const;

export type RenderedEmail = {
  subject: string;
  html: string;
  text: string;
};

type TemplateInput = {
  locale: string;
  name: string;
  url: string;
};

type EmailNamespace = "Email" | "Email.verification" | "Email.passwordReset";

function normalizeLocale(candidate: string): SupportedLocale {
  return hasLocale(SUPPORTED_LOCALES, candidate) ? candidate : "zh-CN";
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function createEmailTranslator<const Namespace extends EmailNamespace>(
  locale: SupportedLocale,
  namespace: Namespace,
) {
  return createTranslator({
    locale,
    messages: catalogs[locale],
    namespace,
  });
}

function renderEmail(
  input: TemplateInput,
  category: "verification" | "passwordReset",
): RenderedEmail {
  const locale = normalizeLocale(input.locale);
  const tRoot = createEmailTranslator(locale, "Email");
  const t = createEmailTranslator(locale, `Email.${category}`);
  const greeting = t("greeting", { name: input.name });
  const subject = t("subject");
  const escapedUrl = escapeHtml(input.url);

  const html = `<!doctype html>
<html lang="${locale}">
  <body style="margin:0;background:#f7f7f4;color:#171715;font-family:Arial,sans-serif">
    <div style="max-width:560px;margin:0 auto;padding:32px 20px">
      <p style="margin:0 0 24px;font-size:14px;font-weight:700">${escapeHtml(tRoot("brand"))}</p>
      <div style="background:#ffffff;border:1px solid #e1e1db;border-radius:8px;padding:28px">
        <h1 style="margin:0 0 20px;font-size:24px;line-height:1.3">${escapeHtml(t("heading"))}</h1>
        <p style="margin:0 0 12px;font-size:16px;line-height:1.6">${escapeHtml(greeting)}</p>
        <p style="margin:0 0 24px;font-size:16px;line-height:1.6">${escapeHtml(t("body"))}</p>
        <a href="${escapedUrl}" style="display:inline-block;background:#e4572e;color:#ffffff;text-decoration:none;padding:12px 18px;border-radius:6px;font-weight:700">${escapeHtml(t("action"))}</a>
        <p style="margin:24px 0 8px;font-size:14px;line-height:1.5;color:#57574f">${escapeHtml(t("fallback"))}</p>
        <p style="margin:0;font-size:14px;line-height:1.5;word-break:break-all"><a href="${escapedUrl}" style="color:#b83e1c">${escapedUrl}</a></p>
        <p style="margin:24px 0 0;font-size:13px;line-height:1.5;color:#696960">${escapeHtml(t("footer"))}</p>
      </div>
    </div>
  </body>
</html>`;

  const text = [tRoot("brand"), greeting, t("body"), input.url, t("footer")].join("\n\n");

  return { subject, html, text };
}

export function renderVerificationEmail(input: TemplateInput): RenderedEmail {
  return renderEmail(input, "verification");
}

export function renderPasswordResetEmail(input: TemplateInput): RenderedEmail {
  return renderEmail(input, "passwordReset");
}
