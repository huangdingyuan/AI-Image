import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSessionMock } = vi.hoisted(() => ({
  getSessionMock: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("@/server/auth", () => ({
  auth: {
    api: {
      getSession: getSessionMock,
    },
  },
}));

import { getSession, requireAdmin, requireUser } from "@/server/auth/guards";

const activeUser = {
  id: "user-1",
  name: "Ada",
  email: "ada@example.com",
  emailVerified: true,
  locale: "zh-CN",
  role: "user",
  disabledAt: null,
};

describe("auth guards", () => {
  beforeEach(() => {
    getSessionMock.mockReset();
  });

  it("returns the Better Auth session", async () => {
    const session = { user: activeUser, session: { id: "session-1" } };
    getSessionMock.mockResolvedValue(session);

    await expect(getSession()).resolves.toBe(session);
  });

  it("rejects missing and disabled users", async () => {
    getSessionMock.mockResolvedValueOnce(null);
    await expect(requireUser()).rejects.toThrow("UNAUTHORIZED");

    getSessionMock.mockResolvedValueOnce({
      user: { ...activeUser, disabledAt: new Date("2026-12-19T00:00:00Z") },
    });
    await expect(requireUser()).rejects.toThrow("UNAUTHORIZED");
  });

  it("returns an active user", async () => {
    getSessionMock.mockResolvedValue({ user: activeUser });
    await expect(requireUser()).resolves.toEqual(activeUser);
  });

  it("requires the admin role in addition to an active session", async () => {
    getSessionMock.mockResolvedValueOnce({ user: activeUser });
    await expect(requireAdmin()).rejects.toThrow("FORBIDDEN");

    const admin = { ...activeUser, id: "admin-1", role: "admin" };
    getSessionMock.mockResolvedValueOnce({ user: admin });
    await expect(requireAdmin()).resolves.toEqual(admin);
  });
});
