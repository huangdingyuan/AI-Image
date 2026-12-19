import { ZodError } from "zod";
import { requireUser } from "@/server/auth/guards";
import {
  CreditAuthorizationError,
  CreditIdempotencyConflictError,
  InsufficientCreditsError,
} from "@/server/credits/errors";
import {
  createRateLimitedResponse,
  enforceRateLimit,
  getClientIp,
  RateLimitExceededError,
  type RateLimitKind,
} from "@/server/rate-limit";
import { dispatchPendingOutbox } from "@/server/outbox/service";
import {
  GenerationAuthorizationError,
  GenerationBatchNotFoundError,
  GenerationUnverifiedEmailError,
  UnfinishedBatchLimitError,
} from "./errors";
import { getGenerationBatchForUser } from "./queries";
import { createGenerationRequest } from "./service";
import { generationRequestSchema, type GenerationRequestInput } from "./validation";

type AuthenticatedUser = {
  id: string;
};

export type GenerationPostDependencies = {
  requireUser: () => Promise<AuthenticatedUser>;
  enforceRateLimit: (kind: RateLimitKind, identifier: string) => Promise<void>;
  getClientIp: (request: Request) => string;
  createGenerationRequest: (
    input: GenerationRequestInput,
  ) => Promise<{ batchId: string; itemIds: string[] }>;
};

export type GenerationBatchGetDependencies = {
  requireUser: () => Promise<AuthenticatedUser>;
  enforceRateLimit: (kind: RateLimitKind, identifier: string) => Promise<void>;
  getGenerationBatchForUser: typeof getGenerationBatchForUser;
  dispatchPendingOutbox: (limit: number, options?: { userId?: string }) => Promise<unknown>;
};

const defaultPostDependencies: GenerationPostDependencies = {
  requireUser,
  enforceRateLimit,
  getClientIp,
  createGenerationRequest,
};

const defaultBatchGetDependencies: GenerationBatchGetDependencies = {
  requireUser,
  enforceRateLimit,
  getGenerationBatchForUser,
  dispatchPendingOutbox,
};

function jsonError(code: string, status: number) {
  return Response.json({ error: code }, { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorResponse(error: unknown) {
  if (error instanceof ZodError) {
    return jsonError("invalid_input", 400);
  }
  if (error instanceof RateLimitExceededError) {
    return createRateLimitedResponse(error.retryAfterSeconds);
  }
  if (error instanceof UnfinishedBatchLimitError) {
    return createRateLimitedResponse(error.retryAfterSeconds);
  }
  if (error instanceof GenerationUnverifiedEmailError) {
    return jsonError("unverified_email", 403);
  }
  if (error instanceof InsufficientCreditsError) {
    return jsonError("insufficient_credits", 402);
  }
  if (error instanceof CreditIdempotencyConflictError) {
    return jsonError("idempotency_conflict", 409);
  }
  if (error instanceof GenerationBatchNotFoundError) {
    return jsonError("not_found", 404);
  }
  if (error instanceof GenerationAuthorizationError) {
    return jsonError("unauthorized", 401);
  }
  if (error instanceof CreditAuthorizationError) {
    return jsonError("forbidden", 403);
  }
  if (error instanceof Error && error.message === "UNAUTHORIZED") {
    return jsonError("unauthorized", 401);
  }
  if (error instanceof Error && error.message === "FORBIDDEN") {
    return jsonError("forbidden", 403);
  }
  return jsonError("internal_error", 500);
}

export async function handleGenerationPost(
  request: Request,
  deps: GenerationPostDependencies = defaultPostDependencies,
) {
  try {
    const currentUser = await deps.requireUser();
    const ip = deps.getClientIp(request);
    await deps.enforceRateLimit("generateUserBurst", currentUser.id);
    await deps.enforceRateLimit("generateUser", currentUser.id);
    await deps.enforceRateLimit("generateIp", ip);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError("invalid_input", 400);
    }

    const input = generationRequestSchema.parse({
      ...(isRecord(body) ? body : {}),
      userId: currentUser.id,
    });
    const result = await deps.createGenerationRequest(input);
    return Response.json(result, { status: 202 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleGenerationBatchGet(
  request: Request,
  batchId: string,
  deps: GenerationBatchGetDependencies = defaultBatchGetDependencies,
) {
  try {
    const currentUser = await deps.requireUser();
    await deps.enforceRateLimit("statusUser", currentUser.id);
    const batch = await deps.getGenerationBatchForUser(currentUser.id, batchId);

    try {
      await deps.dispatchPendingOutbox(4, { userId: currentUser.id });
    } catch {
      // Status remains readable while pending outbox rows are retried later.
    }

    return Response.json(batch, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
}
