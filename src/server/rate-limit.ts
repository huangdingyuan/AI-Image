import { Ratelimit, type Duration } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { env } from "@/server/env";

export type RateLimitKind =
  | "register"
  | "login"
  | "forgotPassword"
  | "generateUser"
  | "generateUserBurst"
  | "generateIp"
  | "statusUser";

export type RateLimiter = {
  limit(identifier: string): Promise<{
    success: boolean;
    reset: number;
    limit?: number;
    remaining?: number;
  }>;
};

export type RateLimitDependencies = {
  limiters?: Partial<Record<RateLimitKind, RateLimiter>>;
  now?: () => number;
};

export class RateLimitExceededError extends Error {
  readonly code = "rate_limited";

  constructor(readonly retryAfterSeconds: number) {
    super("Rate limit exceeded");
    this.name = "RateLimitExceededError";
  }
}

const redis = new Redis({
  url: env.UPSTASH_REDIS_REST_URL,
  token: env.UPSTASH_REDIS_REST_TOKEN,
});

function createLimiter(kind: RateLimitKind, tokens: number, window: Duration) {
  return new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(tokens, window),
    prefix: `ai-image-generator:${kind}`,
  });
}

export const limiters: Record<RateLimitKind, RateLimiter> = {
  register: createLimiter("register", 5, "1h"),
  login: createLimiter("login", 10, "10m"),
  forgotPassword: createLimiter("forgotPassword", 3, "1h"),
  generateUser: createLimiter("generateUser", 20, "1h"),
  generateUserBurst: createLimiter("generateUserBurst", 1, "10s"),
  generateIp: createLimiter("generateIp", 40, "1h"),
  statusUser: createLimiter("statusUser", 120, "1m"),
};

export async function enforceRateLimit(
  kind: RateLimitKind,
  identifier: string,
  deps: RateLimitDependencies = {},
): Promise<void> {
  const limiter = deps.limiters?.[kind] ?? limiters[kind];
  const result = await limiter.limit(identifier);
  if (result.success) return;

  const now = deps.now?.() ?? Date.now();
  const retryAfterSeconds = Math.max(1, Math.ceil((result.reset - now) / 1000));
  throw new RateLimitExceededError(retryAfterSeconds);
}

export function createRateLimitedResponse(retryAfterSeconds: number) {
  return Response.json(
    { error: "rate_limited" },
    {
      status: 429,
      headers: {
        "Retry-After": String(Math.max(1, Math.ceil(retryAfterSeconds))),
      },
    },
  );
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const vercelForwarded = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercelForwarded) return vercelForwarded;

  return "unknown";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const value = await request.clone().json();
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

function normalizedEmail(body: Record<string, unknown> | null) {
  return typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
}

export async function rateLimitAuthRequest(
  request: Request,
  deps: RateLimitDependencies = {},
): Promise<Response | null> {
  if (request.method !== "POST") return null;

  const pathname = new URL(request.url).pathname.replace(/\/+$/, "");
  if (!pathname.startsWith("/api/auth/")) return null;
  const endpoint = pathname.slice("/api/auth".length);
  const ip = getClientIp(request);

  try {
    if (endpoint === "/sign-up/email") {
      await enforceRateLimit("register", `ip:${ip}`, deps);
      return null;
    }

    if (endpoint === "/sign-in/email") {
      const email = normalizedEmail(await readJsonObject(request));
      await enforceRateLimit("login", `ip:${ip}:email:${email || "unknown"}`, deps);
      return null;
    }

    if (endpoint === "/request-password-reset" || endpoint === "/forget-password") {
      const email = normalizedEmail(await readJsonObject(request));
      await enforceRateLimit("forgotPassword", email ? `email:${email}` : `ip:${ip}`, deps);
      return null;
    }

    return null;
  } catch (error) {
    if (error instanceof RateLimitExceededError) {
      return createRateLimitedResponse(error.retryAfterSeconds);
    }
    throw error;
  }
}
