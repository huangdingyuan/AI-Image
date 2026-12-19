import { describe, expect, it } from "vitest";
import { ALLOWED_ASPECT_RATIOS, PRODUCT_RULES, SUPPORTED_LOCALES } from "@/config/product";

describe("product rules", () => {
  it("matches the approved MVP limits", () => {
    expect(PRODUCT_RULES).toEqual({
      welcomeCredits: 30,
      creditCostPerImage: 1,
      maxImagesPerBatch: 4,
      maxPromptLength: 1000,
      maxProviderMinutes: 5,
    });
    expect(ALLOWED_ASPECT_RATIOS).toEqual(["1:1", "3:4", "4:3", "16:9", "9:16"]);
    expect(SUPPORTED_LOCALES).toEqual(["zh-CN", "en"]);
  });
});
