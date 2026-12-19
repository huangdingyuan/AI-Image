import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminConsole } from "@/components/admin/admin-console";

const userId = "51111111-1111-4111-8111-111111111111";
const templateId = "41111111-1111-4111-8111-111111111111";
const batchId = "61111111-1111-4111-8111-111111111111";

function templateResponse() {
  return {
    id: templateId,
    slug: "editorial",
    titleZh: "编辑风格",
    titleEn: "Editorial",
    descriptionZh: "克制的编辑摄影风格",
    descriptionEn: "Restrained editorial photography",
    promptPrefix: "editorial photography",
    defaultRatio: "4:3",
    coverUrl: `/api/admin/templates/${templateId}/cover`,
    enabled: true,
    sortOrder: 10,
    createdAt: "2026-12-19T10:00:00.000Z",
    updatedAt: "2026-12-19T10:00:00.000Z",
  };
}

function installFetchMock() {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? "GET";
    if (url.startsWith("/api/admin/users") && method === "GET") {
      return Response.json({
        users: [
          {
            id: userId,
            name: "Ada Lovelace",
            email: "ada@example.com",
            locale: "en",
            emailVerified: true,
            disabledAt: null,
            balance: 5,
            createdAt: "2026-12-19T10:00:00.000Z",
            updatedAt: "2026-12-19T10:00:00.000Z",
          },
        ],
        page: 1,
        pageSize: 25,
        hasMore: false,
      });
    }
    if (url.endsWith(`/api/admin/users/${userId}/credits`) && method === "POST") {
      return Response.json({ userId, balance: 15 });
    }
    if (url.startsWith("/api/admin/templates") && method === "GET") {
      return Response.json({
        templates: [templateResponse()],
        page: 1,
        pageSize: 25,
        hasMore: false,
      });
    }
    if (url === "/api/admin/templates" && method === "POST") {
      return Response.json(templateResponse(), { status: 201 });
    }
    if (url.startsWith("/api/admin/tasks") && method === "GET") {
      return Response.json({
        tasks: [
          {
            batchId,
            userId,
            status: "failed",
            promptLength: 42,
            requestedCount: 2,
            cost: 2,
            itemStatusCounts: {
              queued: 0,
              submitting: 0,
              processing: 0,
              finalizing: 0,
              succeeded: 1,
              failed: 1,
            },
            retryCount: 2,
            refundedCount: 1,
            unrefundedFailedCount: 0,
            errorCodes: ["provider_timeout"],
            createdAt: "2026-12-19T10:00:00.000Z",
            updatedAt: "2026-12-19T10:00:00.000Z",
            completedAt: "2026-12-19T10:01:00.000Z",
          },
        ],
        page: 1,
        pageSize: 25,
        hasMore: false,
      });
    }
    return Response.json({ error: "not_found" }, { status: 404 });
  });
}

beforeEach(() => {
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => "blob:admin-preview"),
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AdminConsole", () => {
  it("loads users and requires a reason before posting an idempotent credit adjustment", async () => {
    const fetchMock = installFetchMock();
    render(<AdminConsole locale="en" />);

    expect(screen.getByRole("heading", { name: "Admin console" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Users" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("ada@example.com")).toBeInTheDocument();
    expect(screen.getByText("5 credits")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Adjust credits" }));
    const dialog = screen.getByRole("dialog", { name: "Adjust credits" });
    fireEvent.change(within(dialog).getByLabelText("Reason"), {
      target: { value: "beta support" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Apply adjustment" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "Enter a whole number from -1000 to 1000.",
    );
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).endsWith(`/api/admin/users/${userId}/credits`),
      ),
    ).toBe(false);

    fireEvent.change(within(dialog).getByLabelText("Credit change"), { target: { value: "10" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Apply adjustment" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/admin/users/${userId}/credits`,
        expect.objectContaining({ method: "POST" }),
      );
    });
    const postCall = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith(`/api/admin/users/${userId}/credits`),
    );
    const body = JSON.parse(String(postCall?.[1]?.body)) as {
      amount: number;
      reason: string;
      idempotencyKey: string;
    };
    expect(body).toMatchObject({ amount: 10, reason: "beta support" });
    expect(body.idempotencyKey).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(await screen.findByText("Credit balance updated to 15.")).toBeInTheDocument();
  });

  it("renders a bilingual template editor with preview, ratio, sort, enabled, and required audit reason", async () => {
    const fetchMock = installFetchMock();
    render(<AdminConsole locale="en" />);
    await screen.findByText("ada@example.com");

    fireEvent.click(screen.getByRole("tab", { name: "Templates" }));
    expect(await screen.findByText("Editorial")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Create template" }));

    const dialog = screen.getByRole("dialog", { name: "Create template" });
    for (const label of [
      "Slug",
      "Chinese title",
      "English title",
      "Chinese description",
      "English description",
      "Prompt prefix",
      "Default ratio",
      "Sort order",
      "Published",
      "Cover image",
      "Audit reason",
    ]) {
      expect(within(dialog).getByLabelText(label)).toBeInTheDocument();
    }

    fireEvent.change(within(dialog).getByLabelText("Slug"), {
      target: { value: "new-template" },
    });
    fireEvent.change(within(dialog).getByLabelText("Chinese title"), {
      target: { value: "新模板" },
    });
    fireEvent.change(within(dialog).getByLabelText("English title"), {
      target: { value: "New template" },
    });
    fireEvent.change(within(dialog).getByLabelText("Chinese description"), {
      target: { value: "中文描述" },
    });
    fireEvent.change(within(dialog).getByLabelText("English description"), {
      target: { value: "English description" },
    });
    fireEvent.change(within(dialog).getByLabelText("Prompt prefix"), {
      target: { value: "studio portrait" },
    });
    fireEvent.change(within(dialog).getByLabelText("Default ratio"), {
      target: { value: "16:9" },
    });
    fireEvent.change(within(dialog).getByLabelText("Sort order"), {
      target: { value: "15" },
    });
    fireEvent.change(within(dialog).getByLabelText("Audit reason"), {
      target: { value: "Add spring campaign" },
    });
    const image = new File([Buffer.from("fake-png")], "cover.png", { type: "image/png" });
    fireEvent.change(within(dialog).getByLabelText("Cover image"), {
      target: { files: [image] },
    });
    expect(await within(dialog).findByAltText("Template cover preview")).toHaveAttribute(
      "src",
      "blob:admin-preview",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Create template" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/templates",
        expect.objectContaining({ method: "POST", body: expect.any(FormData) }),
      );
    });
    const postCall = fetchMock.mock.calls.find(
      ([url, init]) => url === "/api/admin/templates" && init?.method === "POST",
    );
    const body = postCall?.[1]?.body as FormData;
    expect(body.get("reason")).toBe("Add spring campaign");
    expect(body.get("defaultRatio")).toBe("16:9");
    expect(body.get("sortOrder")).toBe("15");
    expect(body.get("enabled")).toBe("true");
    expect(body.get("cover")).toBeInstanceOf(File);
  });

  it("shows safe task aggregates without prompt content and supports status filtering", async () => {
    const fetchMock = installFetchMock();
    render(<AdminConsole locale="en" />);
    await screen.findByText("ada@example.com");

    fireEvent.click(screen.getByRole("tab", { name: "Tasks" }));
    expect(await screen.findByText(batchId)).toBeInTheDocument();
    expect(screen.getByText("42 chars")).toBeInTheDocument();
    expect(screen.getByText("2 retries")).toBeInTheDocument();
    expect(screen.getByText("Refunded 1/1")).toBeInTheDocument();
    expect(screen.getByText("provider_timeout")).toBeInTheDocument();
    expect(screen.queryByText("TOP_SECRET_PROMPT_CONTENT")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Failed" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/tasks?status=failed&page=1",
        expect.objectContaining({ headers: { accept: "application/json" } }),
      );
    });
  });

  it("renders localized Chinese admin navigation", () => {
    installFetchMock();
    render(<AdminConsole locale="zh-CN" />);

    expect(screen.getByRole("heading", { name: "管理后台" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "用户" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "模板" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "任务" })).toBeInTheDocument();
  });
});
