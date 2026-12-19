import { Readable } from "node:stream";
import { requireUser } from "@/server/auth/guards";
import { workErrorResponse, PRIVATE_NO_STORE_HEADERS } from "@/server/works/http";
import { getWorkObjectForUser } from "@/server/works/service";

type WorkImageRouteProps = {
  params: Promise<{ workId: string }>;
};

const INLINE_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export async function GET(_request: Request, { params }: WorkImageRouteProps) {
  try {
    const [currentUser, { workId }] = await Promise.all([requireUser(), params]);
    const { work, object } = await getWorkObjectForUser(currentUser.id, workId);
    const inlineImage = INLINE_IMAGE_TYPES.has(work.mimeType);
    const headers = new Headers({
      ...PRIVATE_NO_STORE_HEADERS,
      "Content-Type": inlineImage ? work.mimeType : "application/octet-stream",
      "Content-Disposition": inlineImage ? "inline" : "attachment",
      "X-Content-Type-Options": "nosniff",
    });
    if (object.contentLength !== null) {
      headers.set("Content-Length", String(object.contentLength));
    }

    const body = Readable.toWeb(object.body) as ReadableStream<Uint8Array>;
    return new Response(body, { status: 200, headers });
  } catch (error) {
    return workErrorResponse(error);
  }
}
