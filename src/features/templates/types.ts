import type { AspectRatio } from "@/config/product";

export type TemplateView = {
  id: string;
  slug: string;
  titleZh: string;
  titleEn: string;
  descriptionZh: string;
  descriptionEn: string;
  promptPrefix: string;
  defaultRatio: AspectRatio;
  coverKey: string;
  sortOrder: number;
};
