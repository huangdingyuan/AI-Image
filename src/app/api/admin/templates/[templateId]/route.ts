import { z } from "zod";
import { requireAdmin } from "@/server/auth/guards";
import {
  ADMIN_PRIVATE_HEADERS,
  adminErrorResponse,
  readAdminJsonObject,
  readTemplateMultipart,
} from "@/server/admin/http";
import {
  MAX_TEMPLATE_COVER_BYTES,
  setTemplateEnabledAsAdmin,
  updateTemplateAsAdmin,
  type UpdateTemplateAsAdminInput,
} from "@/server/admin/templates";

type TemplateRouteProps = {
  params: Promise<{ templateId: string }>;
};

const enabledInputSchema = z
  .object({
    enabled: z.boolean(),
    reason: z
      .string()
      .max(500)
      .refine((value) => value.trim().length > 0),
  })
  .strict();

export async function PATCH(request: Request, { params }: TemplateRouteProps) {
  try {
    const actor = await requireAdmin();
    const { templateId } = await params;
    const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";

    if (contentType.startsWith("application/json")) {
      const parsed = enabledInputSchema.parse(await readAdminJsonObject(request));
      const updated = await setTemplateEnabledAsAdmin(actor.id, {
        id: templateId,
        enabled: parsed.enabled,
        reason: parsed.reason,
      });
      return Response.json(updated, { status: 200, headers: ADMIN_PRIVATE_HEADERS });
    }

    const { fields, cover } = await readTemplateMultipart(request, {
      requireCover: false,
      maxCoverBytes: MAX_TEMPLATE_COVER_BYTES,
    });
    const updated = await updateTemplateAsAdmin(actor.id, {
      ...fields,
      id: templateId,
      ...(cover ? { cover } : {}),
    } as UpdateTemplateAsAdminInput);
    return Response.json(updated, { status: 200, headers: ADMIN_PRIVATE_HEADERS });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
