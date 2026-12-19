import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db/client";
import { user } from "@/server/db/schema";
import { AdminServiceError } from "./errors";

const actorIdSchema = z.string().trim().min(1);

export async function requireActiveAdmin(actorId: string) {
  const parsedActorId = actorIdSchema.parse(actorId);
  const [actor] = await db
    .select({ id: user.id, role: user.role, disabledAt: user.disabledAt })
    .from(user)
    .where(eq(user.id, parsedActorId))
    .limit(1);

  if (!actor || actor.role !== "admin" || actor.disabledAt !== null) {
    throw new AdminServiceError("FORBIDDEN", "FORBIDDEN");
  }
  return actor;
}
