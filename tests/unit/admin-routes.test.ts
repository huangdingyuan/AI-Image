// @vitest-environment node

import { Readable } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readTemplateMultipart } from "@/server/admin/http";
import { AdminServiceError } from "@/server/admin/errors";

const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  listAdminUsers: vi.fn(),
  adjustUserCreditsAsAdmin: vi.fn(),
  listAdminTemplates: vi.fn(),
  createTemplateAsAdmin: vi.fn(),
  updateTemplateAsAdmin: vi.fn(),
  setTemplateEnabledAsAdmin: vi.fn(),
  getAdminTemplateCover: vi.fn(),
  listAdminTasks: vi.fn(),
}));

vi.mock("@/server/auth/guards", () => ({
  requireAdmin: mocks.requireAdmin,
}));

vi.mock("@/server/admin/users", () => ({
  listAdminUsers: mocks.listAdminUsers,
  adjustUserCreditsAsAdmin: mocks.adjustUserCreditsAsAdmin,
}));

vi.mock("@/server/admin/templates", () => ({
  MAX_TEMPLATE_COVER_BYTES: 10 * 1024 * 1024,
  listAdminTemplates: mocks.listAdminTemplates,
  createTemplateAsAdmin: mocks.createTemplateAsAdmin,
  updateTemplateAsAdmin: mocks.updateTemplateAsAdmin,
  setTemplateEnabledAsAdmin: mocks.setTemplateEnabledAsAdmin,
  getAdminTemplateCover: mocks.getAdminTemplateCover,
}));

vi.mock("@/server/admin/tasks", () => ({
  listAdminTasks: mocks.listAdminTasks,
}));

import { GET as getTasks } from "@/app/api/admin/tasks/route";
import { PATCH as updateTemplate } from "@/app/api/admin/templates/[templateId]/route";
import { GET as getTemplateCover } from "@/app/api/admin/templates/[templateId]/cover/route";
import { GET as getTemplates, POST as createTemplate } from "@/app/api/admin/templates/route";
import { POST as adjustCredits } from "@/app/api/admin/users/[userId]/credits/route";
import { GET as getUsers } from "@/app/api/admin/users/route";

const templateId = "41111111-1111-4111-8111-111111111111";
const userId = "51111111-1111-4111-8111-111111111111";

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.requireAdmin.mockResolvedValue({ id: "admin-1", role: "admin" });
});

describe("admin API routes", () => {
  it("returns safe paginated user results", async () => {
    mocks.listAdminUsers.mockResolvedValue({
      users: [],
      page: 2,
      pageSize: 25,
      hasMore: false,
    });

    const response = await getUsers(
      new Request("http://localhost/api/admin/users?query=ada&page=2&pageSize=25"),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(mocks.listAdminUsers).toHaveBeenCalledWith("admin-1", {
      query: "ada",
      page: 2,
      pageSize: 25,
    });
    await expect(response.json()).resolves.toEqual({
      users: [],
      page: 2,
      pageSize: 25,
      hasMore: false,
    });
  });

  it("maps a stale non-admin actor reload to a safe forbidden response", async () => {
    mocks.listAdminUsers.mockRejectedValue(new AdminServiceError("FORBIDDEN"));

    const response = await getUsers(new Request("http://localhost/api/admin/users"));

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "forbidden" });
  });

  it("rejects a non-admin guard result at the API layer", async () => {
    mocks.requireAdmin.mockRejectedValue(new Error("FORBIDDEN"));

    const response = await getTemplates(new Request("http://localhost/api/admin/templates"));

    expect(response.status).toBe(403);
    expect(mocks.listAdminTemplates).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toEqual({ error: "forbidden" });
  });

  it("rejects malformed or short-reason credit adjustments before calling the service", async () => {
    const response = await adjustCredits(
      new Request(`http://localhost/api/admin/users/${userId}/credits`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          amount: 10,
          reason: "no",
          idempotencyKey: "69d522c3-1a11-4dc0-b2b7-f15573a5aa09",
        }),
      }),
      { params: Promise.resolve({ userId }) },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid_input" });
    expect(mocks.adjustUserCreditsAsAdmin).not.toHaveBeenCalled();
  });

  it("passes signed credit deltas, required reasons, and UUID idempotency keys to the domain wrapper", async () => {
    mocks.adjustUserCreditsAsAdmin.mockResolvedValue(15);

    const response = await adjustCredits(
      new Request(`http://localhost/api/admin/users/${userId}/credits`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          amount: 10,
          reason: "beta support",
          idempotencyKey: "69d522c3-1a11-4dc0-b2b7-f15573a5aa09",
        }),
      }),
      { params: Promise.resolve({ userId }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.adjustUserCreditsAsAdmin).toHaveBeenCalledWith("admin-1", {
      userId,
      amount: 10,
      reason: "beta support",
      idempotencyKey: "69d522c3-1a11-4dc0-b2b7-f15573a5aa09",
    });
    await expect(response.json()).resolves.toEqual({ userId, balance: 15 });
  });

  it("rejects an oversized template cover before reading or writing it", async () => {
    const form = new FormData();
    form.set("slug", "oversized-template");
    form.set("titleZh", "测试");
    form.set("titleEn", "Test");
    form.set("descriptionZh", "测试描述");
    form.set("descriptionEn", "Test description");
    form.set("promptPrefix", "test prompt");
    form.set("defaultRatio", "1:1");
    form.set("enabled", "true");
    form.set("sortOrder", "10");
    form.set("reason", "Create template");
    form.set(
      "cover",
      new File([Buffer.alloc(10 * 1024 * 1024 + 1)], "cover.png", { type: "image/png" }),
    );

    const response = await createTemplate(
      new Request("http://localhost/api/admin/templates", {
        method: "POST",
        body: form,
      }),
    );

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({ error: "file_too_large" });
    expect(mocks.createTemplateAsAdmin).not.toHaveBeenCalled();
  });

  it("caps a chunked multipart stream before formData parsing when no content length exists", async () => {
    let pulls = 0;
    const chunk = new Uint8Array(1024 * 1024);
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pulls >= 12) {
          controller.close();
          return;
        }
        pulls += 1;
        controller.enqueue(chunk);
      },
    });
    const request = new Request("http://localhost/api/admin/templates", {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=smoke" },
      body,
      duplex: "half",
    } as RequestInit & { duplex: "half" });
    const parseFormData = vi.fn(async () => new FormData());

    expect(request.headers.get("content-length")).toBeNull();
    await expect(
      readTemplateMultipart(
        request,
        { requireCover: true, maxCoverBytes: 10 * 1024 * 1024 },
        { parseFormData },
      ),
    ).rejects.toMatchObject({ code: "file_too_large" });

    expect(parseFormData).not.toHaveBeenCalled();
    expect(pulls).toBeLessThanOrEqual(11);
  });

  it("routes the inline enable toggle through the audited enable service with a reason", async () => {
    mocks.setTemplateEnabledAsAdmin.mockResolvedValue({
      id: templateId,
      slug: "editorial",
      titleZh: "编辑",
      titleEn: "Editorial",
      descriptionZh: "描述",
      descriptionEn: "Description",
      promptPrefix: "editorial",
      defaultRatio: "4:3",
      coverUrl: `/api/admin/templates/${templateId}/cover`,
      enabled: false,
      sortOrder: 10,
      createdAt: "2026-12-19T10:00:00.000Z",
      updatedAt: "2026-12-19T10:00:00.000Z",
    });

    const response = await updateTemplate(
      new Request(`http://localhost/api/admin/templates/${templateId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: false, reason: "Take poster offline for review" }),
      }),
      { params: Promise.resolve({ templateId }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.setTemplateEnabledAsAdmin).toHaveBeenCalledWith("admin-1", {
      id: templateId,
      enabled: false,
      reason: "Take poster offline for review",
    });
    expect(JSON.stringify(await response.json())).not.toContain("coverKey");
  });

  it("parses multipart template edits and passes the required audit reason", async () => {
    mocks.updateTemplateAsAdmin.mockResolvedValue({
      id: templateId,
      slug: "editorial",
      titleZh: "编辑",
      titleEn: "Updated Editorial",
      descriptionZh: "描述",
      descriptionEn: "Description",
      promptPrefix: "editorial",
      defaultRatio: "4:3",
      coverUrl: `/api/admin/templates/${templateId}/cover`,
      enabled: true,
      sortOrder: 10,
      createdAt: "2026-12-19T10:00:00.000Z",
      updatedAt: "2026-12-19T10:00:00.000Z",
    });
    const form = new FormData();
    form.set("titleEn", "Updated Editorial");
    form.set("sortOrder", "12");
    form.set("enabled", "true");
    form.set("reason", "Clarify gallery copy");

    const response = await updateTemplate(
      new Request(`http://localhost/api/admin/templates/${templateId}`, {
        method: "PATCH",
        body: form,
      }),
      { params: Promise.resolve({ templateId }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.updateTemplateAsAdmin).toHaveBeenCalledWith("admin-1", {
      id: templateId,
      titleEn: "Updated Editorial",
      sortOrder: 12,
      enabled: true,
      reason: "Clarify gallery copy",
    });
  });

  it("never returns raw database or provider errors", async () => {
    mocks.listAdminTasks.mockRejectedValue(
      new Error("postgres://secret-database raw provider stack"),
    );

    const response = await getTasks(new Request("http://localhost/api/admin/tasks"));

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: "internal_error" });
  });

  it("filters task status safely and preserves private no-store headers", async () => {
    mocks.listAdminTasks.mockResolvedValue({
      tasks: [],
      page: 1,
      pageSize: 25,
      hasMore: false,
    });

    const response = await getTasks(
      new Request("http://localhost/api/admin/tasks?status=failed&page=1&pageSize=10"),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(mocks.listAdminTasks).toHaveBeenCalledWith("admin-1", {
      status: "failed",
      page: 1,
      pageSize: 10,
    });
  });

  it("does not expose a storage key through the admin template cover route", async () => {
    mocks.listAdminTemplates.mockResolvedValue({
      templates: [],
      page: 1,
      pageSize: 25,
      hasMore: false,
    });
    mocks.getAdminTemplateCover.mockResolvedValue({
      body: Readable.from(Buffer.from("image-bytes")),
      contentType: "image/png",
      contentLength: 11,
    });

    const response = await getTemplates(new Request("http://localhost/api/admin/templates"));
    expect(response.status).toBe(200);
    expect(JSON.stringify(await response.json())).not.toContain("coverKey");

    const coverResponse = await getTemplateCover(
      new Request(`http://localhost/api/admin/templates/${templateId}/cover`),
      { params: Promise.resolve({ templateId }) },
    );
    expect(coverResponse.status).toBe(200);
    expect(coverResponse.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(coverResponse.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await coverResponse.text()).toBe("image-bytes");
  });
});
