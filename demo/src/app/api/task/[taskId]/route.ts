import { NextResponse } from "next/server";
import { getGenerationStatus, ProviderError } from "@/lib/qwen";

export const runtime = "nodejs";

function invalidTaskId(value: string) {
  return !/^[A-Za-z0-9-]{1,128}$/.test(value);
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ taskId: string }> },
) {
  const { taskId } = await context.params;
  if (invalidTaskId(taskId)) {
    return NextResponse.json({ error: "invalid_input" }, { status: 400 });
  }

  try {
    const status = await getGenerationStatus(taskId);
    const headers = { "Cache-Control": "no-store" };

    if (status.state === "queued" || status.state === "processing") {
      return NextResponse.json({ status: status.state }, { headers });
    }
    if (status.state === "failed") {
      return NextResponse.json(
        { status: "failed", error: status.code, retryable: status.retryable },
        { headers },
      );
    }

    return NextResponse.json(
      {
        status: "succeeded",
        imageUrl: `/api/image?url=${encodeURIComponent(status.imageUrl)}`,
      },
      { headers },
    );
  } catch (error) {
    if (error instanceof ProviderError) {
      return NextResponse.json(
        { error: error.code },
        { status: error.retryable ? 503 : 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { error: "internal_error" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
