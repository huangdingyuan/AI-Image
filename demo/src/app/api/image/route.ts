import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 30;

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

function isAllowedImageUrl(value: string) {
  const url = new URL(value);
  return url.protocol === "https:" && url.hostname.toLowerCase().endsWith(".aliyuncs.com");
}

async function fetchAllowedImage(initialUrl: string) {
  let current = initialUrl;

  for (let redirects = 0; redirects <= 3; redirects += 1) {
    if (!isAllowedImageUrl(current)) {
      throw new Error("invalid_image_url");
    }

    const response = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new Error("invalid_image_url");
      current = new URL(location, current).toString();
      continue;
    }

    return response;
  }

  throw new Error("invalid_image_url");
}

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const imageUrl = requestUrl.searchParams.get("url");
  const download = requestUrl.searchParams.get("download") === "1";

  if (!imageUrl || !URL.canParse(imageUrl) || !isAllowedImageUrl(imageUrl)) {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }

  try {
    const response = await fetchAllowedImage(imageUrl);
    if (!response.ok) {
      return NextResponse.json({ error: "image_unavailable" }, { status: 502 });
    }

    const contentType = response.headers.get("content-type")?.split(";")[0]?.trim() || "";
    if (!ALLOWED_TYPES.has(contentType)) {
      return NextResponse.json({ error: "invalid_image" }, { status: 502 });
    }

    const declaredLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: "image_too_large" }, { status: 413 });
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: "image_too_large" }, { status: 413 });
    }

    const extension = contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg";
    const headers = new Headers({
      "Content-Type": contentType,
      "Content-Length": String(buffer.byteLength),
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    });
    if (download) {
      headers.set("Content-Disposition", `attachment; filename="qwen-image.${extension}"`);
    }

    return new Response(buffer, { status: 200, headers });
  } catch {
    return NextResponse.json({ error: "image_unavailable" }, { status: 502 });
  }
}
