import { Readable } from "node:stream";
import { createObjectStorage } from "@/server/storage/factory";
import { StorageObjectNotFoundError } from "@/server/storage/types";
import { getEnabledTemplateCover, TemplateNotFoundError } from "@/server/templates/service";

type TemplateCoverRouteProps = {
  params: Promise<{ slug: string }>;
};

const PUBLIC_CACHE_HEADERS = {
  "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
  "X-Content-Type-Options": "nosniff",
};

const INLINE_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export async function GET(_request: Request, { params }: TemplateCoverRouteProps) {
  try {
    const { slug } = await params;
    const { coverKey } = await getEnabledTemplateCover(slug);
    const object = await createObjectStorage().getObject(coverKey, "public");
    const contentType = object.contentType?.split(";", 1)[0]?.trim().toLowerCase();
    const inlineImage = contentType ? INLINE_IMAGE_TYPES.has(contentType) : false;
    const headers = new Headers({
      ...PUBLIC_CACHE_HEADERS,
      "Content-Type": inlineImage ? contentType! : "application/octet-stream",
      "Content-Disposition": inlineImage ? "inline" : "attachment",
    });
    if (object.contentLength !== null) {
      headers.set("Content-Length", String(object.contentLength));
    }
    return new Response(Readable.toWeb(object.body) as ReadableStream<Uint8Array>, {
      status: 200,
      headers,
    });
  } catch (error) {
    if (error instanceof TemplateNotFoundError || error instanceof StorageObjectNotFoundError) {
      return Response.json({ error: "not_found" }, { status: 404, headers: PUBLIC_CACHE_HEADERS });
    }
    return Response.json({ error: "internal_error" }, { status: 500 });
  }
}
