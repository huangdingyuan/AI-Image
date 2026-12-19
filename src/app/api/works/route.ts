import { requireUser } from "@/server/auth/guards";
import { workErrorResponse, PRIVATE_NO_STORE_HEADERS } from "@/server/works/http";
import { listWorksForUser } from "@/server/works/service";

const statuses = new Set([
  "queued",
  "processing",
  "active",
  "completed",
  "partially_failed",
  "failed",
]);

export async function GET(request: Request) {
  try {
    const currentUser = await requireUser();
    const url = new URL(request.url);
    const status = url.searchParams.get("status");
    const cursor = url.searchParams.get("cursor");
    const limitValue = url.searchParams.get("limit");
    if (status && !statuses.has(status)) {
      return Response.json(
        { error: "invalid_query" },
        { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
      );
    }

    const result = await listWorksForUser(currentUser.id, {
      cursor: cursor || undefined,
      status: status
        ? (status as
            "queued" | "processing" | "active" | "completed" | "partially_failed" | "failed")
        : undefined,
      limit: limitValue ? Number(limitValue) : undefined,
    });

    return Response.json(result, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
  } catch (error) {
    return workErrorResponse(error);
  }
}
