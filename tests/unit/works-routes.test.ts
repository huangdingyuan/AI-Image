// @vitest-environment node

import { Readable } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  getWorkObjectForUser: vi.fn(),
  getWorkDownloadUrlForUser: vi.fn(),
}));

vi.mock("@/server/auth/guards", () => ({
  requireUser: mocks.requireUser,
}));

vi.mock("@/server/works/service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/works/service")>();
  return {
    ...actual,
    getWorkObjectForUser: mocks.getWorkObjectForUser,
    getWorkDownloadUrlForUser: mocks.getWorkDownloadUrlForUser,
  };
});

import { GET as downloadWork } from "@/app/api/works/[workId]/download/route";
import { GET as imageWork } from "@/app/api/works/[workId]/image/route";
import { WorksAccessError } from "@/server/works/service";

const workId = "91111111-1111-4111-8111-111111111111";

describe("protected work routes", () => {
  beforeEach(() => {
    mocks.requireUser.mockReset();
    mocks.getWorkObjectForUser.mockReset();
    mocks.getWorkDownloadUrlForUser.mockReset();
    mocks.requireUser.mockResolvedValue({ id: "owner-1" });
  });

  it("streams private images with private no-store caching and no storage key", async () => {
    mocks.getWorkObjectForUser.mockResolvedValue({
      work: {
        id: workId,
        userId: "owner-1",
        objectKey: "works/owner-1/SECRET_OBJECT_KEY.png",
        mimeType: "image/png",
        deletedAt: null,
      },
      object: {
        body: Readable.from(Buffer.from("image-bytes")),
        contentType: "image/png",
        contentLength: 11,
      },
    });

    const response = await imageWork(new Request(`http://localhost/api/works/${workId}/image`), {
      params: Promise.resolve({ workId }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    expect(response.headers.get("vary")).toBe("Cookie");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(await response.text()).toBe("image-bytes");
    expect(JSON.stringify([...response.headers])).not.toContain("SECRET_OBJECT_KEY");
  });

  it("redirects downloads to the storage provider's 60-second signed URL", async () => {
    mocks.getWorkDownloadUrlForUser.mockResolvedValue(
      "https://private.example/works/item.png?expires=60",
    );

    const response = await downloadWork(
      new Request(`http://localhost/api/works/${workId}/download`),
      { params: Promise.resolve({ workId }) },
    );

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "https://private.example/works/item.png?expires=60",
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store, max-age=0");
  });

  it("returns only a safe error code when ownership fails", async () => {
    mocks.getWorkObjectForUser.mockRejectedValue(new WorksAccessError("FORBIDDEN"));

    const response = await imageWork(new Request(`http://localhost/api/works/${workId}/image`), {
      params: Promise.resolve({ workId }),
    });

    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("private, no-store, max-age=0");
    await expect(response.json()).resolves.toEqual({ error: "forbidden" });
  });
});
