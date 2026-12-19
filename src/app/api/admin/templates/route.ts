import { requireAdmin } from "@/server/auth/guards";
import {
  ADMIN_PRIVATE_HEADERS,
  adminErrorResponse,
  readTemplateMultipart,
} from "@/server/admin/http";
import {
  MAX_TEMPLATE_COVER_BYTES,
  createTemplateAsAdmin,
  listAdminTemplates,
  type CreateTemplateAsAdminInput,
} from "@/server/admin/templates";

function optionalNumber(value: string | null) {
  return value === null ? undefined : Number(value);
}

export async function GET(request: Request) {
  try {
    const actor = await requireAdmin();
    const url = new URL(request.url);
    const result = await listAdminTemplates(actor.id, {
      query: url.searchParams.get("query") ?? undefined,
      page: optionalNumber(url.searchParams.get("page")),
      pageSize: optionalNumber(url.searchParams.get("pageSize")),
    });
    return Response.json(result, { status: 200, headers: ADMIN_PRIVATE_HEADERS });
  } catch (error) {
    return adminErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAdmin();
    const { fields, cover } = await readTemplateMultipart(request, {
      requireCover: true,
      maxCoverBytes: MAX_TEMPLATE_COVER_BYTES,
    });
    const created = await createTemplateAsAdmin(actor.id, {
      ...fields,
      cover,
    } as CreateTemplateAsAdminInput);
    return Response.json(created, { status: 201, headers: ADMIN_PRIVATE_HEADERS });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
