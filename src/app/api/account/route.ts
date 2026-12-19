import { z, ZodError } from "zod";
import {
  deleteAccountForUser,
  AccountServiceError,
  updateAccountLocale,
} from "@/server/account/service";
import { requireRecentSession, requireUser } from "@/server/auth/guards";
import { SUPPORTED_LOCALES } from "@/config/product";

const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
};

function jsonError(error: string, status: number, extraHeaders: Record<string, string> = {}) {
  return Response.json({ error }, { status, headers: { ...headers, ...extraHeaders } });
}

function accountErrorResponse(error: unknown) {
  if (error instanceof ZodError) return jsonError("invalid_input", 400);
  if (error instanceof AccountServiceError) {
    if (error.code === "RECENT_AUTH_REQUIRED") return jsonError("recent_auth_required", 403);
    if (error.code === "CONFIRMATION_MISMATCH") return jsonError("confirmation_mismatch", 400);
    return jsonError("account_unavailable", 404);
  }
  if (error instanceof Error && error.message === "UNAUTHORIZED") {
    return jsonError("unauthorized", 401);
  }
  if (error instanceof Error && error.message === "RECENT_AUTH_REQUIRED") {
    return jsonError("recent_auth_required", 403);
  }
  return jsonError("internal_error", 500);
}

export async function PATCH(request: Request) {
  try {
    const currentUser = await requireUser();
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError("invalid_input", 400);
    }
    const parsed = z
      .object({ locale: z.enum(SUPPORTED_LOCALES) })
      .strict()
      .parse(body);
    const result = await updateAccountLocale({ userId: currentUser.id, locale: parsed.locale });
    return Response.json(result, { status: 200, headers });
  } catch (error) {
    return accountErrorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const current = await requireRecentSession();
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError("invalid_input", 400);
    }
    const parsed = z.object({ confirmationEmail: z.string() }).strict().parse(body);
    const result = await deleteAccountForUser({
      userId: current.user.id,
      confirmationEmail: parsed.confirmationEmail,
      sessionCreatedAt: current.session.createdAt,
    });
    return Response.json(result, {
      status: 200,
      headers: { ...headers, "Clear-Site-Data": '"cookies"' },
    });
  } catch (error) {
    return accountErrorResponse(error);
  }
}
