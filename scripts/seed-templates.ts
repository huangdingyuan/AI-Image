import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { db, pool } from "@/server/db/client";
import type { Database } from "@/server/db/types";
import { template } from "@/server/db/schema";

export const TEMPLATE_COVER_KEYS = {
  cinematicPortrait: "templates/cinematic-portrait/cover.webp",
  productAd: "templates/product-ad/cover.webp",
  architectureConcept: "templates/architecture-concept/cover.webp",
  minimalPoster: "templates/minimal-poster/cover.webp",
  filmScene: "templates/film-scene/cover.webp",
} as const;

export const TEMPLATE_SEEDS = [
  {
    slug: "cinematic-portrait",
    titleZh: "电影感肖像",
    titleEn: "Cinematic Portrait",
    descriptionZh: "用柔和光线和克制色彩塑造富有故事感的人物肖像。",
    descriptionEn: "Shape a storytelling portrait with soft light and restrained color.",
    promptPrefix: "cinematic portrait, soft directional lighting, restrained color palette",
    defaultRatio: "3:4",
    coverKey: TEMPLATE_COVER_KEYS.cinematicPortrait,
    enabled: true,
    sortOrder: 10,
  },
  {
    slug: "product-ad",
    titleZh: "产品广告",
    titleEn: "Product Ad",
    descriptionZh: "为产品打造干净、清晰且具有商业质感的广告画面。",
    descriptionEn: "Create clean, legible product imagery with polished commercial styling.",
    promptPrefix: "premium product advertisement, studio lighting, clear focal point",
    defaultRatio: "1:1",
    coverKey: TEMPLATE_COVER_KEYS.productAd,
    enabled: true,
    sortOrder: 20,
  },
  {
    slug: "architecture-concept",
    titleZh: "建筑概念",
    titleEn: "Architecture Concept",
    descriptionZh: "探索空间结构、材质与自然环境之间的平衡。",
    descriptionEn: "Explore the balance between structure, material, and natural surroundings.",
    promptPrefix: "architectural concept visualization, precise geometry, natural materials",
    defaultRatio: "4:3",
    coverKey: TEMPLATE_COVER_KEYS.architectureConcept,
    enabled: true,
    sortOrder: 30,
  },
  {
    slug: "minimal-poster",
    titleZh: "极简海报",
    titleEn: "Minimal Poster",
    descriptionZh: "以有限元素和大面积留白形成鲜明视觉焦点。",
    descriptionEn: "Build a strong focal point with limited elements and generous negative space.",
    promptPrefix: "minimal graphic poster, bold composition, generous negative space",
    defaultRatio: "9:16",
    coverKey: TEMPLATE_COVER_KEYS.minimalPoster,
    enabled: true,
    sortOrder: 40,
  },
  {
    slug: "film-scene",
    titleZh: "电影场景",
    titleEn: "Film Scene",
    descriptionZh: "用宽银幕构图、氛围光和层次构建电影画面。",
    descriptionEn: "Construct a widescreen film still with atmospheric light and depth.",
    promptPrefix: "widescreen cinematic film still, atmospheric lighting, layered composition",
    defaultRatio: "16:9",
    coverKey: TEMPLATE_COVER_KEYS.filmScene,
    enabled: true,
    sortOrder: 50,
  },
] as const;

export async function seedTemplates(database: Database = db) {
  for (const seed of TEMPLATE_SEEDS) {
    await database
      .insert(template)
      .values(seed)
      .onConflictDoUpdate({
        target: template.slug,
        set: {
          ...seed,
          updatedAt: new Date(),
        },
      });
  }
  return TEMPLATE_SEEDS.length;
}

const entryPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : null;
if (entryPath === import.meta.url) {
  try {
    const count = await seedTemplates();
    console.log(`Seeded ${count} deterministic templates.`);
  } finally {
    await pool.end();
  }
}
