import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceShell } from "@/components/workspace/workspace-shell";
import { GENERATION_DRAFT_STORAGE_KEY, saveGenerationDraft } from "@/features/generation/schema";
import type { TemplateView } from "@/features/templates/types";

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

const template: TemplateView = {
  id: "41111111-1111-4111-8111-111111111111",
  slug: "editorial",
  titleZh: "编辑风格",
  titleEn: "Editorial",
  descriptionZh: "克制的编辑摄影风格",
  descriptionEn: "Restrained editorial photography",
  promptPrefix: "Archive",
  defaultRatio: "16:9",
  sortOrder: 1,
};

function successfulSubmission(batchId: string, itemId: string) {
  return {
    ok: true,
    status: 202,
    json: async () => ({ batchId, itemIds: [itemId] }),
  } as Response;
}

describe("WorkspaceShell", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/zh-CN");
    pushMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  it("saves an unauthenticated draft and routes to localized login", () => {
    render(
      <WorkspaceShell
        locale="zh-CN"
        isAuthenticated={false}
        credits={null}
        templates={[template]}
        initialBatches={[]}
        recentWorks={[]}
      />,
    );

    fireEvent.change(screen.getByLabelText("提示词"), {
      target: { value: "A quiet gallery" },
    });
    fireEvent.change(screen.getByLabelText("风格模板"), {
      target: { value: template.id },
    });
    fireEvent.click(screen.getByRole("button", { name: "增加生成数量" }));
    fireEvent.click(screen.getByRole("button", { name: /生成图片/ }));

    expect(
      JSON.parse(window.sessionStorage.getItem(GENERATION_DRAFT_STORAGE_KEY) ?? "null"),
    ).toEqual({
      prompt: "A quiet gallery",
      aspectRatio: "16:9",
      count: 2,
      templateId: template.id,
    });
    expect(pushMock).toHaveBeenCalledWith("/login?returnTo=%2Fzh-CN");
  });

  it("restores a draft after login and discards it from session storage", async () => {
    saveGenerationDraft(window.sessionStorage, {
      prompt: "Restored gallery",
      aspectRatio: "16:9",
      count: 3,
      templateId: template.id,
    });

    render(
      <WorkspaceShell
        locale="zh-CN"
        isAuthenticated
        credits={27}
        templates={[template]}
        initialBatches={[]}
        recentWorks={[]}
      />,
    );

    await waitFor(() => {
      expect(screen.getByLabelText("提示词")).toHaveValue("Restored gallery");
    });
    expect(screen.getByRole("button", { name: "16:9" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("风格模板")).toHaveValue(template.id);
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(window.sessionStorage.getItem(GENERATION_DRAFT_STORAGE_KEY)).toBeNull();
  });

  it("reuses the same idempotency key when retrying a failed network submission", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("RAW_NETWORK_SECRET"))
      .mockResolvedValueOnce(
        successfulSubmission(
          "71111111-1111-4111-8111-111111111111",
          "81111111-1111-4111-8111-111111111111",
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <WorkspaceShell
        locale="zh-CN"
        isAuthenticated
        credits={10}
        templates={[]}
        initialBatches={[]}
        recentWorks={[]}
      />,
    );

    fireEvent.change(screen.getByLabelText("提示词"), {
      target: { value: "A room with morning light" },
    });
    fireEvent.click(screen.getByRole("button", { name: /生成图片/ }));

    expect(
      await screen.findByText("网络连接失败，请重试。相同提交不会重复扣费。"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "重试提交" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const firstBody = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    const secondBody = JSON.parse(fetchMock.mock.calls[1][1].body as string);

    expect(firstBody.idempotencyKey).toBe(secondBody.idempotencyKey);
    expect(screen.getByText("剩余 9 张")).toBeInTheDocument();
    expect(screen.getByText("当前任务")).toBeInTheDocument();
  });

  it("hydrates active jobs and recent works from server data", () => {
    render(
      <WorkspaceShell
        locale="zh-CN"
        isAuthenticated
        credits={26}
        templates={[]}
        initialBatches={[
          {
            batchId: "71111111-1111-4111-8111-111111111111",
            status: "processing",
            requestedCount: 1,
            prompt: "A resumed gallery batch",
            aspectRatio: "4:3",
            createdAt: "2026-12-19T00:00:00.000Z",
            items: [
              {
                itemId: "81111111-1111-4111-8111-111111111111",
                status: "processing",
                errorCode: null,
                workId: null,
              },
            ],
          },
        ]}
        recentWorks={[
          {
            id: "91111111-1111-4111-8111-111111111111",
            prompt: "Recent gallery work",
            createdAt: "2026-12-18T00:00:00.000Z",
            width: 1024,
            height: 1024,
          },
        ]}
      />,
    );

    expect(screen.getAllByText("A resumed gallery batch").length).toBeGreaterThan(0);
    expect(screen.getAllByText("正在生成").length).toBeGreaterThan(0);
    expect(screen.getByRole("img", { name: /Recent gallery work/ })).toHaveAttribute(
      "src",
      "/api/works/91111111-1111-4111-8111-111111111111/image",
    );
  });

  it("renders a succeeded hydrated item without its work as unavailable, not refunded", () => {
    render(
      <WorkspaceShell
        locale="zh-CN"
        isAuthenticated
        credits={27}
        templates={[]}
        initialBatches={[
          {
            batchId: "71111111-1111-4111-8111-111111111111",
            status: "processing",
            requestedCount: 1,
            prompt: "A batch with a deleted work",
            aspectRatio: "1:1",
            createdAt: "2026-12-19T00:00:00.000Z",
            items: [
              {
                itemId: "81111111-1111-4111-8111-111111111111",
                status: "succeeded",
                errorCode: null,
                workId: null,
              },
            ],
          },
        ]}
        recentWorks={[]}
      />,
    );

    expect(screen.getAllByText("作品不可用").length).toBeGreaterThan(0);
    expect(screen.getByText("作品已删除或暂不可用。")).toBeInTheDocument();
    expect(screen.queryByText("生成失败")).not.toBeInTheDocument();
    expect(screen.queryByText("额度已退回")).not.toBeInTheDocument();
  });

  it("creates a new idempotency key for a new logical draft after completion", async () => {
    const fetchMock = vi.fn(async (...args: Parameters<typeof fetch>) => {
      void args;
      return successfulSubmission(
        "71111111-1111-4111-8111-111111111111",
        "81111111-1111-4111-8111-111111111111",
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <WorkspaceShell
        locale="zh-CN"
        isAuthenticated
        credits={10}
        templates={[]}
        initialBatches={[]}
        recentWorks={[]}
      />,
    );

    fireEvent.change(screen.getByLabelText("提示词"), {
      target: { value: "First draft" },
    });
    fireEvent.click(screen.getByRole("button", { name: /生成图片/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("button", { name: /生成图片/ })).toBeEnabled());

    fireEvent.change(screen.getByLabelText("提示词"), {
      target: { value: "Second draft" },
    });
    fireEvent.click(screen.getByRole("button", { name: /生成图片/ }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    const firstBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    const secondBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(firstBody.idempotencyKey).not.toBe(secondBody.idempotencyKey);
  });
});
