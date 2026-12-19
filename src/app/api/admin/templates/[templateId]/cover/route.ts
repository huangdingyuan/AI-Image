import { Readable } from "node:stream";
import { requireAdmin } from "@/server/auth/guards";
import { ADMIN_PRIVATE_HEADERS, adminErrorResponse } from "@/server/admin/http";
import { getAdminTemplateCover } from "@/server/admin/templates";

type TemplateCoverRouteProps = {
  params: Promise<{ templateId: string }>;
};

const INLINE_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export async function GET(_request: Request, { params }: TemplateCoverRouteProps) {
  try {
    const actor = await requireAdmin();
    const { templateId } = await params;
    const object = await getAdminTemplateCover(actor.id, templateId);
    const contentType = object.contentType?.split(";", 1)[0]?.trim().toLowerCase();
    const inlineImage = contentType ? INLINE_IMAGE_TYPES.has(contentType) : false;
    const headers = new Headers({
      ...ADMIN_PRIVATE_HEADERS,
      "Content-Type": inlineImage ? contentType! : "application/octet-stream",
      "Content-Disposition": inlineImage ? "inline" : "attachment",
      "X-Content-Type-Options": "nosniff",
    });
    if (object.contentLength !== null) {
      headers.set("Content-Length", String(object.contentLength));
    }
    return new Response(Readable.toWeb(object.body) as ReadableStream<Uint8Array>, {
      status: 200,
      headers,
    });
  } catch (error) {
    return adminErrorResponse(error);
  }
}
