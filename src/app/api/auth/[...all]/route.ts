import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/server/auth";
import { rateLimitAuthRequest } from "@/server/rate-limit";

const handlers = toNextJsHandler(auth);

export const GET = handlers.GET;

export async function POST(request: Request) {
  const limited = await rateLimitAuthRequest(request);
  if (limited) return limited;
  return handlers.POST(request);
}
