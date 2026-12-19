import { requireAdmin } from "@/server/auth/guards";
import { ADMIN_PRIVATE_HEADERS, adminErrorResponse } from "@/server/admin/http";
import { listAdminTasks, type AdminTaskStatus } from "@/server/admin/tasks";

function optionalNumber(value: string | null) {
  return value === null ? undefined : Number(value);
}

export async function GET(request: Request) {
  try {
    const actor = await requireAdmin();
    const url = new URL(request.url);
    const status = url.searchParams.get("status");
    const result = await listAdminTasks(actor.id, {
      ...(status ? { status: status as AdminTaskStatus } : {}),
      page: optionalNumber(url.searchParams.get("page")),
      pageSize: optionalNumber(url.searchParams.get("pageSize")),
    });
    return Response.json(result, { status: 200, headers: ADMIN_PRIVATE_HEADERS });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
