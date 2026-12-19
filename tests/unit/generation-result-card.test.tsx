import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getWorkspaceMessages } from "@/features/generation/messages";
import { GenerationResultCard } from "@/features/works/generation-result-card";

describe("GenerationResultCard", () => {
  afterEach(cleanup);

  it("shows a localized standard error and retries a failed item", () => {
    const onRetry = vi.fn();
    render(
      <GenerationResultCard
        locale="zh-CN"
        copy={getWorkspaceMessages("zh-CN")}
        prompt="A gallery interior"
        status="failed"
        errorCode="provider_timeout"
        onRetry={onRetry}
      />,
    );

    expect(screen.getByText("生成超时，额度已退回。")).toBeInTheDocument();
    expect(screen.getByText("额度已退回")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("never renders an unknown raw error code", () => {
    render(
      <GenerationResultCard
        locale="en"
        copy={getWorkspaceMessages("en")}
        prompt="A gallery interior"
        status="failed"
        errorCode={"RAW_PROVIDER_SECRET" as never}
      />,
    );

    expect(screen.queryByText(/RAW_PROVIDER_SECRET/)).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "Something went wrong. Try again later. Failed generations are refunded automatically.",
      ),
    ).toBeInTheDocument();
  });

  it("uses protected work image and download URLs for a completed result", () => {
    render(
      <GenerationResultCard
        locale="zh-CN"
        copy={getWorkspaceMessages("zh-CN")}
        prompt="A quiet gallery"
        status="succeeded"
        workId="work-1"
        createdAt="2026-12-19T00:00:00.000Z"
      />,
    );

    expect(screen.getByRole("img", { name: /A quiet gallery/ })).toHaveAttribute(
      "src",
      "/api/works/work-1/image",
    );
    expect(screen.getByRole("link", { name: "下载" })).toHaveAttribute(
      "href",
      "/api/works/work-1/download",
    );
  });
});
