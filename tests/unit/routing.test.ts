import { describe, expect, it } from "vitest";
import { resolveLocale } from "@/i18n/request";

describe("locale routing", () => {
  it("resolves supported candidates and falls back to zh-CN", () => {
    expect(resolveLocale("en")).toBe("en");
    expect(resolveLocale("zh-CN")).toBe("zh-CN");
    expect(resolveLocale("fr")).toBe("zh-CN");
    expect(resolveLocale(undefined)).toBe("zh-CN");
  });
});
