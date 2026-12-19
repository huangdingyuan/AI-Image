import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PromptPanel } from "@/components/workspace/prompt-panel";
import { getWorkspaceMessages } from "@/features/generation/messages";

describe("PromptPanel", () => {
  afterEach(cleanup);

  it("disables generation for an empty prompt and shows remaining credits", () => {
    render(<PromptPanel credits={27} isAuthenticated onSubmit={vi.fn()} />);

    expect(screen.getByText("剩余 27 张")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /生成图片/ })).toBeDisabled();
  });

  it("submits the prompt, selected ratio, and count", () => {
    const onSubmit = vi.fn();
    render(<PromptPanel credits={27} isAuthenticated onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText("提示词"), {
      target: { value: "A quiet gallery at dawn" },
    });
    fireEvent.click(screen.getByRole("button", { name: "16:9" }));
    fireEvent.click(screen.getByRole("button", { name: "增加生成数量" }));
    fireEvent.click(screen.getByRole("button", { name: /生成图片/ }));

    expect(onSubmit).toHaveBeenCalledWith({
      prompt: "A quiet gallery at dawn",
      aspectRatio: "16:9",
      count: 2,
      templateId: null,
    });
  });

  it("limits the generation count to one through four", () => {
    render(<PromptPanel credits={27} isAuthenticated onSubmit={vi.fn()} />);

    const increase = screen.getByRole("button", { name: "增加生成数量" });
    const decrease = screen.getByRole("button", { name: "减少生成数量" });

    expect(decrease).toBeDisabled();
    fireEvent.click(increase);
    fireEvent.click(increase);
    fireEvent.click(increase);

    expect(screen.getByText("4")).toBeInTheDocument();
    expect(increase).toBeDisabled();
  });

  it("applies a selected template's default ratio and prompt prefix", () => {
    const onSubmit = vi.fn();
    const template = {
      id: "41111111-1111-4111-8111-111111111111",
      slug: "editorial",
      titleZh: "编辑风格",
      titleEn: "Editorial",
      descriptionZh: "克制的编辑摄影风格",
      descriptionEn: "Restrained editorial photography",
      promptPrefix: "Archive",
      defaultRatio: "16:9" as const,
      coverKey: "templates/editorial.webp",
      sortOrder: 1,
    };
    render(<PromptPanel credits={27} isAuthenticated onSubmit={onSubmit} templates={[template]} />);

    fireEvent.change(screen.getByLabelText("提示词"), {
      target: { value: "A room" },
    });
    fireEvent.change(screen.getByLabelText("风格模板"), {
      target: { value: template.id },
    });

    expect(screen.getByRole("button", { name: "16:9" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("14/1000")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /生成图片/ }));
    expect(onSubmit).toHaveBeenCalledWith({
      prompt: "A room",
      aspectRatio: "16:9",
      count: 1,
      templateId: template.id,
    });
  });

  it("uses the English catalog for visible and error copy", () => {
    render(
      <PromptPanel
        credits={27}
        isAuthenticated
        onSubmit={vi.fn()}
        copy={getWorkspaceMessages("en")}
        submitErrorCode="rate_limited"
      />,
    );

    expect(screen.getByText("27 credits left")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Retry submission/ })).toBeDisabled();
    expect(screen.getByText(getWorkspaceMessages("en").errors.rate_limited)).toBeInTheDocument();
  });
});
