// @vitest-environment node

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TemplateGallery } from "@/components/templates/template-gallery";

describe("TemplateGallery", () => {
  it("uses the public slug cover route and returns to the generator with the template query", () => {
    const html = renderToStaticMarkup(
      createElement(TemplateGallery, {
        locale: "en",
        templates: [
          {
            id: "41111111-1111-4111-8111-111111111111",
            slug: "editorial",
            titleZh: "编辑风格",
            titleEn: "Editorial",
            descriptionZh: "克制的编辑摄影风格",
            descriptionEn: "Restrained editorial photography",
            promptPrefix: "SECRET_PROMPT_PREFIX",
            defaultRatio: "4:3",
            sortOrder: 1,
          },
        ],
      }),
    );

    expect(html).toContain("/api/templates/editorial/cover");
    expect(html).toContain("/en?template=editorial");
    expect(html).toContain("Use template");
    expect(html).not.toContain("SECRET_PROMPT_PREFIX");
    expect(html).not.toContain("coverKey");
  });
});
