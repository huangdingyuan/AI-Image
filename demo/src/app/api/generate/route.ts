import { NextResponse } from "next/server";
import { MAX_PROMPT_LENGTH, ASPECT_RATIOS, type AspectRatio } from "@/lib/options";
import { ProviderError, submitGeneration } from "@/lib/qwen";

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_BODY_BYTES = 4_096;

type RateBucket = {
  lastRequestAt: number;
  hourStartedAt: number;
  count: number;
};

const rateBuckets = new Map<string, RateBucket>();

function clientId(request: Request) {
  const forwarded =
    request.headers.get("x-vercel-forwarded-for") ||
    request.headers.get("x-forwarded-for") ||
    "unknown";
  return forwarded.split(",")[0]!.trim();
}

function consumeRateLimit(ip: string) {
  const now = Date.now();
  const existing = rateBuckets.get(ip);
  if (!existing || now - existing.hourStartedAt >= 3_600_000) {
    rateBuckets.set(ip, { lastRequestAt: now, hourStartedAt: now, count: 1 });
    return { allowed: true, retryAfter: 0 };
  }

  if (now - existing.lastRequestAt < 8_000) {
    return { allowed: false, retryAfter: Math.ceil((8_000 - (now - existing.lastRequestAt)) / 1_000) };
  }
  if (existing.count >= 10) {
    return {
      allowed: false,
      retryAfter: Math.ceil((3_600_000 - (now - existing.hourStartedAt)) / 1_000),
    };
  }

  existing.lastRequestAt = now;
  existing.count += 1;
  return { allowed: true, retryAfter: 0 };
}

function errorResponse(code: string, status: number) {
  return NextResponse.json({ error: code }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const rate = consumeRateLimit(clientId(request));
  if (!rate.allowed) {
    const response = errorResponse("rate_limited", 429);
    response.headers.set("Retry-After", String(rate.retryAfter));
    return response;
  }

  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return errorResponse("invalid_input", 413);
  }

  let body: unknown;
  try {
    const text = await request.text();
    if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) {
      return errorResponse("invalid_input", 413);
    }
    body = JSON.parse(text);
  } catch {
    return errorResponse("invalid_input", 400);
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return errorResponse("invalid_input", 400);
  }

  const prompt =
    typeof (body as { prompt?: unknown }).prompt === "string"
      ? (body as { prompt: string }).prompt.trim()
      : "";
  const aspectRatio = (body as { aspectRatio?: unknown }).aspectRatio;
  const validRatio = ASPECT_RATIOS.some((item) => item.value === aspectRatio);

  if (!prompt || prompt.length > MAX_PROMPT_LENGTH || !validRatio) {
    return errorResponse("invalid_input", 400);
  }

  try {
    const taskId = await submitGeneration(prompt, aspectRatio as AspectRatio);
    return NextResponse.json({ taskId }, { status: 202, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof ProviderError) {
      return errorResponse(error.code, error.retryable ? 503 : 400);
    }
    return errorResponse("internal_error", 500);
  }
}
