import { ZodError } from "zod";
import { WorksAccessError } from "./service";

export const PRIVATE_NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
};

function jsonError(error: string, status: number) {
  return Response.json({ error }, { status, headers: PRIVATE_NO_STORE_HEADERS });
}

export function workErrorResponse(error: unknown) {
  if (error instanceof ZodError) {
    return jsonError("invalid_query", 400);
  }
  if (error instanceof WorksAccessError) {
    if (error.code === "FORBIDDEN") return jsonError("forbidden", 403);
    if (error.code === "INVALID_QUERY") return jsonError("invalid_query", 400);
    return jsonError("not_found", 404);
  }
  if (error instanceof Error && error.message === "UNAUTHORIZED") {
    return jsonError("unauthorized", 401);
  }
  return jsonError("internal_error", 500);
}
