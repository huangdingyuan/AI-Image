export const SUPPORTED_LOCALES = ["zh-CN", "en"] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export const ALLOWED_ASPECT_RATIOS = ["1:1", "3:4", "4:3", "16:9", "9:16"] as const;
export type AspectRatio = (typeof ALLOWED_ASPECT_RATIOS)[number];

export const PRODUCT_RULES = {
  welcomeCredits: 30,
  creditCostPerImage: 1,
  maxImagesPerBatch: 4,
  maxPromptLength: 1000,
  maxProviderMinutes: 5,
} as const;
