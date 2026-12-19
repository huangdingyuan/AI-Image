// @vitest-environment node

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceShellProps } from "@/components/workspace/workspace-shell";

const mocks = vi.hoisted(() => ({
  capturedProps: null as WorkspaceShellProps | null,
  getSession: vi.fn(),
  listEnabledTemplates: vi.fn(),
  getWorkspaceHydrationForUser: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("@/server/auth/guards", () => ({
  getSession: mocks.getSession,
}));

vi.mock("@/server/templates/service", () => ({
  listEnabledTemplates: mocks.listEnabledTemplates,
}));

vi.mock("@/server/workspace/queries", () => ({
  getWorkspaceHydrationForUser: mocks.getWorkspaceHydrationForUser,
}));

vi.mock("next/navigation", () => ({
  notFound: mocks.notFound,
}));

vi.mock("@/components/workspace/workspace-shell", () => ({
  WorkspaceShell: (props: WorkspaceShellProps) => {
    mocks.capturedProps = props;
    return createElement("div");
  },
}));

import HomePage from "@/app/[locale]/page";

const templateRow = {
  id: "41111111-1111-4111-8111-111111111111",
  slug: "editorial",
  titleZh: "编辑风格",
  titleEn: "Editorial",
  descriptionZh: "克制的编辑摄影风格",
  descriptionEn: "Restrained editorial photography",
  promptPrefix: "Editorial photograph",
  defaultRatio: "4:3",
  coverKey: "templates/private-bucket/editorial-cover.webp",
  enabled: true,
  sortOrder: 1,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe("localized workspace page", () => {
  beforeEach(() => {
    mocks.capturedProps = null;
    mocks.getSession.mockReset();
    mocks.listEnabledTemplates.mockReset();
    mocks.getWorkspaceHydrationForUser.mockReset();
    mocks.notFound.mockClear();
  });

  it("hydrates an authenticated workspace from server queries", async () => {
    mocks.getSession.mockResolvedValue({
      user: { id: "user-1", email: "user@example.com", disabledAt: null },
    });
    mocks.listEnabledTemplates.mockResolvedValue([templateRow]);
    mocks.getWorkspaceHydrationForUser.mockResolvedValue({
      credits: 27,
      activeBatches: [
        {
          batchId: "71111111-1111-4111-8111-111111111111",
          status: "processing",
          requestedCount: 1,
          prompt: "Active batch",
          aspectRatio: "4:3",
          createdAt: "2026-12-19T00:00:00.000Z",
          items: [],
        },
      ],
      recentWorks: [
        {
          id: "91111111-1111-4111-8111-111111111111",
          prompt: "Recent work",
          createdAt: "2026-12-18T00:00:00.000Z",
          width: 1024,
          height: 1024,
        },
      ],
    });

    const page = await HomePage({
      params: Promise.resolve({ locale: "zh-CN" }),
    });
    renderToStaticMarkup(page);

    expect(mocks.getWorkspaceHydrationForUser).toHaveBeenCalledWith("user-1");
    expect(mocks.capturedProps).toMatchObject({
      locale: "zh-CN",
      isAuthenticated: true,
      credits: 27,
      initialBatches: [expect.objectContaining({ prompt: "Active batch" })],
      recentWorks: [expect.objectContaining({ prompt: "Recent work" })],
      templates: [
        {
          id: templateRow.id,
          slug: "editorial",
          titleZh: "编辑风格",
          titleEn: "Editorial",
          descriptionZh: "克制的编辑摄影风格",
          descriptionEn: "Restrained editorial photography",
          promptPrefix: "Editorial photograph",
          defaultRatio: "4:3",
          sortOrder: 1,
        },
      ],
    });
    expect(mocks.capturedProps?.templates[0]).not.toHaveProperty("coverKey");
    expect(JSON.stringify(mocks.capturedProps)).not.toContain(templateRow.coverKey);
  });

  it("passes public templates to guests without querying private workspace data", async () => {
    mocks.getSession.mockResolvedValue(null);
    mocks.listEnabledTemplates.mockResolvedValue([templateRow]);

    const page = await HomePage({
      params: Promise.resolve({ locale: "en" }),
    });
    renderToStaticMarkup(page);

    expect(mocks.getWorkspaceHydrationForUser).not.toHaveBeenCalled();
    expect(mocks.capturedProps).toMatchObject({
      locale: "en",
      isAuthenticated: false,
      credits: null,
      initialBatches: [],
      recentWorks: [],
    });
    expect(mocks.capturedProps?.templates).toHaveLength(1);
    expect(mocks.capturedProps?.templates[0]).not.toHaveProperty("coverKey");
    expect(JSON.stringify(mocks.capturedProps)).not.toContain(templateRow.coverKey);
  });

  it("prefills an enabled template and retry draft from safe query parameters", async () => {
    mocks.getSession.mockResolvedValue(null);
    mocks.listEnabledTemplates.mockResolvedValue([templateRow]);

    const page = await HomePage({
      params: Promise.resolve({ locale: "en" }),
      searchParams: Promise.resolve({
        prompt: "A gallery retry",
        aspectRatio: "16:9",
        count: "1",
      }),
    });
    renderToStaticMarkup(page);
    expect(mocks.capturedProps?.initialDraft).toEqual({
      prompt: "A gallery retry",
      aspectRatio: "16:9",
      count: 1,
    });

    const templatePage = await HomePage({
      params: Promise.resolve({ locale: "en" }),
      searchParams: Promise.resolve({ template: "editorial" }),
    });
    renderToStaticMarkup(templatePage);
    expect(mocks.capturedProps?.initialDraft).toEqual({
      aspectRatio: "4:3",
      templateId: templateRow.id,
    });
  });
});
