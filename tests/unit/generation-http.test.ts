// @vitest-environment node

import { describe, expect, it, vi } from "vitest";
import { InsufficientCreditsError } from "@/server/credits/errors";
import {
  GenerationBatchNotFoundError,
  GenerationUnverifiedEmailError,
} from "@/server/generation/errors";
import {
  handleGenerationBatchGet,
  handleGenerationPost,
  type GenerationBatchGetDependencies,
  type GenerationPostDependencies,
} from "@/server/generation/http";
import { RateLimitExceededError } from "@/server/rate-limit";

function jsonRequest(path: string, body: unknown, ip = "203.0.113.10") {
  return new Request(`https://example.com${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": ip,
    },
    body: JSON.stringify(body),
  });
}

function postDependencies(
  overrides: Partial<GenerationPostDependencies> = {},
): GenerationPostDependencies {
  return {
    requireUser: vi.fn(async () => ({ id: "user-1" })),
    enforceRateLimit: vi.fn(async () => undefined),
    getClientIp: vi.fn(() => "203.0.113.10"),
    createGenerationRequest: vi.fn(async () => ({
      batchId: "batch-1",
      itemIds: ["item-1", "item-2"],
    })),
    ...overrides,
  };
}

describe("generation POST handler", () => {
  it("applies burst, hourly user, and hourly IP limits before returning 202", async () => {
    const calls: Array<[string, string]> = [];
    const createGenerationRequest = vi.fn(async () => ({
      batchId: "batch-1",
      itemIds: ["item-1"],
    }));
    const deps = postDependencies({
      enforceRateLimit: vi.fn(async (kind, identifier) => {
        calls.push([kind, identifier]);
      }),
      createGenerationRequest,
    });
    const request = jsonRequest("/api/generations", {
      prompt: "A lighthouse in fog",
      aspectRatio: "16:9",
      count: 1,
      idempotencyKey: "41111111-1111-4111-8111-111111111111",
    });

    const response = await handleGenerationPost(request, deps);

    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({
      batchId: "batch-1",
      itemIds: ["item-1"],
    });
    expect(calls).toEqual([
      ["generateUserBurst", "user-1"],
      ["generateUser", "user-1"],
      ["generateIp", "203.0.113.10"],
    ]);
    expect(createGenerationRequest).toHaveBeenCalledWith({
      userId: "user-1",
      prompt: "A lighthouse in fog",
      aspectRatio: "16:9",
      count: 1,
      idempotencyKey: "41111111-1111-4111-8111-111111111111",
    });
  });

  it("returns invalid_input without calling the service for invalid JSON input", async () => {
    const createGenerationRequest = vi.fn();
    const response = await handleGenerationPost(
      jsonRequest("/api/generations", {
        prompt: " ",
        aspectRatio: "16:9",
        count: 2,
        idempotencyKey: "41111111-1111-4111-8111-111111111111",
      }),
      postDependencies({ createGenerationRequest }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid_input" });
    expect(createGenerationRequest).not.toHaveBeenCalled();
  });

  it("returns 429 with Retry-After and the standard rate_limited code", async () => {
    const response = await handleGenerationPost(
      jsonRequest("/api/generations", {}),
      postDependencies({
        enforceRateLimit: vi.fn(async () => {
          throw new RateLimitExceededError(7);
        }),
      }),
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("7");
    await expect(response.json()).resolves.toEqual({ error: "rate_limited" });
  });

  it.each([
    [new GenerationUnverifiedEmailError(), 403, "unverified_email"],
    [new InsufficientCreditsError(), 402, "insufficient_credits"],
  ])("maps generation errors without exposing their messages", async (error, status, code) => {
    const response = await handleGenerationPost(
      jsonRequest("/api/generations", {
        prompt: "A lighthouse in fog",
        aspectRatio: "1:1",
        count: 1,
        idempotencyKey: "41111111-1111-4111-8111-111111111111",
      }),
      postDependencies({
        createGenerationRequest: vi.fn(async () => {
          throw error;
        }),
      }),
    );

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ error: code });
  });

  it("never exposes raw database or transport failures", async () => {
    const response = await handleGenerationPost(
      jsonRequest("/api/generations", {
        prompt: "A lighthouse in fog",
        aspectRatio: "1:1",
        count: 1,
        idempotencyKey: "41111111-1111-4111-8111-111111111111",
      }),
      postDependencies({
        createGenerationRequest: vi.fn(async () => {
          throw new Error("RAW_DATABASE_PASSWORD");
        }),
      }),
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: "internal_error" });
  });
});

function getDependencies(
  calls: string[],
  overrides: Partial<GenerationBatchGetDependencies> = {},
): GenerationBatchGetDependencies {
  return {
    requireUser: vi.fn(async () => ({ id: "user-1" })),
    enforceRateLimit: vi.fn(async () => undefined),
    getGenerationBatchForUser: vi.fn(async () => {
      calls.push("query");
      return {
        batchId: "batch-1",
        status: "queued",
        requestedCount: 1,
        items: [
          {
            itemId: "item-1",
            status: "queued",
            errorCode: null,
            workId: null,
          },
        ],
      };
    }),
    dispatchPendingOutbox: vi.fn(async () => {
      calls.push("dispatch");
      return { delivered: 0, failed: 0 };
    }),
    ...overrides,
  };
}

describe("generation GET handler", () => {
  it("rate limits status requests and dispatches at most four rows after ownership succeeds", async () => {
    const calls: string[] = [];
    const deps = getDependencies(calls);
    const request = new Request("https://example.com/api/generations/batch-1");

    const response = await handleGenerationBatchGet(request, "batch-1", deps);

    expect(response.status).toBe(200);
    expect(calls).toEqual(["query", "dispatch"]);
    expect(deps.enforceRateLimit).toHaveBeenCalledWith("statusUser", "user-1");
    expect(deps.dispatchPendingOutbox).toHaveBeenCalledWith(4, { userId: "user-1" });
  });

  it("does not dispatch pending events when ownership verification fails", async () => {
    const calls: string[] = [];
    const dispatchPendingOutbox = vi.fn(async () => {
      calls.push("dispatch");
      return { delivered: 0, failed: 0 };
    });
    const deps = getDependencies(calls, {
      getGenerationBatchForUser: vi.fn(async () => {
        throw new GenerationBatchNotFoundError();
      }),
      dispatchPendingOutbox,
    });

    const response = await handleGenerationBatchGet(
      new Request("https://example.com/api/generations/missing"),
      "missing",
      deps,
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: "not_found" });
    expect(dispatchPendingOutbox).not.toHaveBeenCalled();
  });
});
