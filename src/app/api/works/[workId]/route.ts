import { requireUser } from "@/server/auth/guards";
import { workErrorResponse, PRIVATE_NO_STORE_HEADERS } from "@/server/works/http";
import { deleteWorkForUser } from "@/server/works/service";

type WorkRouteProps = {
  params: Promise<{ workId: string }>;
};

export async function DELETE(_request: Request, { params }: WorkRouteProps) {
  try {
    const [currentUser, { workId }] = await Promise.all([requireUser(), params]);
    const result = await deleteWorkForUser(currentUser.id, workId);
    return Response.json(result, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
  } catch (error) {
    return workErrorResponse(error);
  }
}
