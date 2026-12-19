import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getWorkspaceMessages } from "@/features/generation/messages";
import { TemplateStrip } from "@/features/templates/template-strip";
import type { TemplateView } from "@/features/templates/types";

const templates: TemplateView[] = [
  {
    id: "41111111-1111-4111-8111-111111111111",
    slug: "editorial",
    titleZh: "编辑风格",
    titleEn: "Editorial",
    descriptionZh: "克制的编辑摄影风格",
    descriptionEn: "Restrained editorial photography",
    promptPrefix: "Editorial photograph",
    defaultRatio: "4:3",
    coverKey: "templates/editorial.webp",
    sortOrder: 1,
  },
];

describe("TemplateStrip", () => {
  afterEach(cleanup);

  it("selects a template from the localized strip", () => {
    const onSelect = vi.fn();
    render(
      <TemplateStrip
        templates={templates}
        locale="en"
        selectedTemplateId={null}
        onSelect={onSelect}
        copy={getWorkspaceMessages("en")}
      />,
    );

    const button = screen.getByRole("button", { name: /Use template Editorial/ });
    expect(screen.getByText("Restrained editorial photography")).toBeInTheDocument();
    fireEvent.click(button);
    expect(onSelect).toHaveBeenCalledWith(templates[0]);
  });

  it("shows a quiet empty state when no templates are enabled", () => {
    render(
      <TemplateStrip
        templates={[]}
        locale="zh-CN"
        selectedTemplateId={null}
        onSelect={vi.fn()}
        copy={getWorkspaceMessages("zh-CN")}
      />,
    );

    expect(screen.getByText("暂无可用模板")).toBeInTheDocument();
  });
});
