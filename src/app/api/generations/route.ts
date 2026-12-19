import { handleGenerationPost } from "@/server/generation/http";

export function POST(request: Request) {
  return handleGenerationPost(request);
}
