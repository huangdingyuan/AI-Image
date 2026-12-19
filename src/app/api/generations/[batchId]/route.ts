import { handleGenerationBatchGet } from "@/server/generation/http";

export async function GET(request: Request, context: { params: Promise<{ batchId: string }> }) {
  const { batchId } = await context.params;
  return handleGenerationBatchGet(request, batchId);
}
