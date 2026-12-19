import { describe, expect, it } from "vitest";
import { getLegalDocument } from "@/content/legal";

describe("legal content", () => {
  it("provides complete bilingual terms and privacy documents", () => {
    for (const locale of ["zh-CN", "en"] as const) {
      const terms = getLegalDocument(locale, "terms");
      const privacy = getLegalDocument(locale, "privacy");

      expect(terms.sections.length).toBeGreaterThanOrEqual(12);
      expect(privacy.sections.length).toBeGreaterThanOrEqual(12);
      expect(terms.summary).not.toMatch(/lorem ipsum/i);
      expect(privacy.summary).not.toMatch(/lorem ipsum/i);
      expect(terms.sections.every((section) => section.heading.length > 3)).toBe(true);
      expect(privacy.sections.every((section) => section.heading.length > 3)).toBe(true);
    }

    expect(getLegalDocument("zh-CN", "terms").title).toBe("服务条款");
    expect(getLegalDocument("en", "privacy").title).toBe("Privacy Policy");
  });
});
