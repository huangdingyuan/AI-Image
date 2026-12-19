// @vitest-environment node

import { describe, expect, it, vi } from "vitest";
import {
  enforceRateLimit,
  getClientIp,
  RateLimitExceededError,
  rateLimitAuthRequest,
  type RateLimiter,
} from "@/server/rate-limit";

type InMemoryLimiter = RateLimiter & {
  identifiers: string[];
};

function createMemoryLimiter(
  maxRequests: number,
  options: { now?: () => number; resetAt?: number } = {},
): InMemoryLimiter {
  const counts = new Map<string, number>();
  const now = options.now ?? (() => 1_000_000);
  const identifiers: string[] = [];
  return {
    identifiers,
    async limit(identifier) {
      identifiers.push(identifier);
      const next = (counts.get(identifier) ?? 0) + 1;
      counts.set(identifier, next);
      return {
        success: next <= maxRequests,
        limit: maxRequests,
        remaining: Math.max(0, maxRequests - next),
        reset: options.resetAt ?? now() + 5_000,
      };
    },
  };
}

function authRequest(path: string, body: unknown, ip = "203.0.113.5") {
  return new Request(`https://example.com/api/auth${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": `${ip}, 10.0.0.1`,
    },
    body: JSON.stringify(body),
  });
}

describe("enforceRateLimit", () => {
  it("allows requests through the limit and throws a 429-ready error after it", async () => {
    const now = 100_000;
    const limiter = createMemoryLimiter(1, { resetAt: 104_501 });
    const deps = {
      limiters: { generateUserBurst: limiter },
      now: () => now,
    };

    await expect(enforceRateLimit("generateUserBurst", "user-1", deps)).resolves.toBeUndefined();
    const blocked = enforceRateLimit("generateUserBurst", "user-1", deps);
    await expect(blocked).rejects.toBeInstanceOf(RateLimitExceededError);
    await expect(blocked).rejects.toMatchObject({
      code: "rate_limited",
      retryAfterSeconds: 5,
    });
  });

  it("uses the limiter selected by kind", async () => {
    const generateUser = createMemoryLimiter(1);
    const generateUserBurst = createMemoryLimiter(1);

    await enforceRateLimit("generateUser", "user-1", {
      limiters: { generateUser, generateUserBurst },
    });

    expect(generateUser.identifiers).toEqual(["user-1"]);
    expect(generateUserBurst.identifiers).toEqual([]);
  });
});

describe("Better Auth route-boundary rate limiting", () => {
  it("limits registration by client IP and returns Retry-After plus rate_limited", async () => {
    const limiter = createMemoryLimiter(1, {
      resetAt: 1_005_000,
      now: () => 1_000_000,
    });
    const deps = { limiters: { register: limiter }, now: () => 1_000_000 };
    const firstRequest = authRequest("/sign-up/email", {
      name: "Ada",
      email: "ada@example.com",
      password: "correct-horse-battery",
    });

    await expect(rateLimitAuthRequest(firstRequest, deps)).resolves.toBeNull();
    await expect(firstRequest.json()).resolves.toMatchObject({
      name: "Ada",
      email: "ada@example.com",
    });

    const blocked = await rateLimitAuthRequest(firstRequest, deps);
    expect(blocked?.status).toBe(429);
    expect(blocked?.headers.get("retry-after")).toBe("5");
    await expect(blocked?.json()).resolves.toEqual({ error: "rate_limited" });
    expect(limiter.identifiers).toEqual(["ip:203.0.113.5", "ip:203.0.113.5"]);
  });

  it("limits login by the IP and normalized email combination", async () => {
    const limiter = createMemoryLimiter(1);
    const deps = { limiters: { login: limiter } };
    const sameCombination = authRequest("/sign-in/email", {
      email: "Ada@Example.com",
      password: "wrong",
    });

    await expect(rateLimitAuthRequest(sameCombination, deps)).resolves.toBeNull();
    await expect(sameCombination.json()).resolves.toMatchObject({
      email: "Ada@Example.com",
    });
    const blocked = await rateLimitAuthRequest(
      authRequest("/sign-in/email", {
        email: "ada@example.com",
        password: "wrong",
      }),
      deps,
    );
    expect(blocked?.status).toBe(429);

    await expect(
      rateLimitAuthRequest(
        authRequest(
          "/sign-in/email",
          { email: "ada@example.com", password: "wrong" },
          "198.51.100.8",
        ),
        deps,
      ),
    ).resolves.toBeNull();
    await expect(
      rateLimitAuthRequest(
        authRequest("/sign-in/email", {
          email: "grace@example.com",
          password: "wrong",
        }),
        deps,
      ),
    ).resolves.toBeNull();
  });

  it("limits forgot-password requests by normalized email across IPs", async () => {
    const limiter = createMemoryLimiter(1);
    const deps = { limiters: { forgotPassword: limiter } };

    await expect(
      rateLimitAuthRequest(
        authRequest("/request-password-reset", { email: "Ada@Example.com" }),
        deps,
      ),
    ).resolves.toBeNull();
    const blocked = await rateLimitAuthRequest(
      authRequest("/request-password-reset", { email: "ada@example.com" }, "198.51.100.8"),
      deps,
    );
    expect(blocked?.status).toBe(429);
    await expect(
      rateLimitAuthRequest(
        authRequest("/request-password-reset", { email: "grace@example.com" }),
        deps,
      ),
    ).resolves.toBeNull();
  });

  it("does not consume auth limiters for unrelated paths or non-POST requests", async () => {
    const limiter = createMemoryLimiter(1);
    const limit = vi.spyOn(limiter, "limit");
    const deps = {
      limiters: {
        register: limiter,
        login: limiter,
        forgotPassword: limiter,
      },
    };

    await expect(rateLimitAuthRequest(authRequest("/get-session", {}), deps)).resolves.toBeNull();
    await expect(
      rateLimitAuthRequest(
        new Request("https://example.com/api/auth/sign-up/email", {
          method: "GET",
        }),
        deps,
      ),
    ).resolves.toBeNull();
    expect(limit).not.toHaveBeenCalled();
  });
});

describe("getClientIp", () => {
  it("uses the first forwarded address and falls back safely", () => {
    const forwarded = new Request("https://example.com", {
      headers: { "x-forwarded-for": " 203.0.113.5 , 10.0.0.1" },
    });
    const fallback = new Request("https://example.com", {
      headers: { "x-real-ip": "198.51.100.8" },
    });
    const unknown = new Request("https://example.com");

    expect(getClientIp(forwarded)).toBe("203.0.113.5");
    expect(getClientIp(fallback)).toBe("198.51.100.8");
    expect(getClientIp(unknown)).toBe("unknown");
  });
});
