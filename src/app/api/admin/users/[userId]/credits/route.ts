import { z } from "zod";
import { requireAdmin } from "@/server/auth/guards";
import {
  ADMIN_PRIVATE_HEADERS,
  adminErrorResponse,
  readAdminJsonObject,
} from "@/server/admin/http";
import { adjustUserCreditsAsAdmin } from "@/server/admin/users";

type CreditsRouteProps = {
  params: Promise<{ userId: string }>;
};

const creditsInputSchema = z
  .object({
    amount: z.number().int().min(-1000).max(1000),
    reason: z.string().trim().min(3).max(500),
    idempotencyKey: z.uuid(),
  })
  .strict();

export async function POST(request: Request, { params }: CreditsRouteProps) {
  try {
    const actor = await requireAdmin();
    const [{ userId }, body] = await Promise.all([params, readAdminJsonObject(request, 16 * 1024)]);
    const parsedUserId = z.string().trim().min(1).parse(userId);
    const parsed = creditsInputSchema.parse(body);
    const balance = await adjustUserCreditsAsAdmin(actor.id, {
      userId: parsedUserId,
      ...parsed,
    });
    return Response.json(
      { userId: parsedUserId, balance },
      { status: 200, headers: ADMIN_PRIVATE_HEADERS },
    );
  } catch (error) {
    return adminErrorResponse(error);
  }
}
