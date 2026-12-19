import { headers } from "next/headers";
import { auth } from "@/server/auth";

export async function getSession() {
  return auth.api.getSession({ headers: await headers() });
}

export async function requireUser() {
  const session = await getSession();
  if (!session?.user || session.user.disabledAt) throw new Error("UNAUTHORIZED");
  return session.user;
}

export async function requireRecentSession(maxAgeMs = 15 * 60 * 1000) {
  const session = await getSession();
  if (!session?.user || session.user.disabledAt) throw new Error("UNAUTHORIZED");
  const createdAt = session.session.createdAt;
  if (!(createdAt instanceof Date) || Date.now() - createdAt.getTime() > maxAgeMs) {
    throw new Error("RECENT_AUTH_REQUIRED");
  }
  return session;
}

export async function requireAdmin() {
  const user = await requireUser();
  if (user.role !== "admin") throw new Error("FORBIDDEN");
  return user;
}
