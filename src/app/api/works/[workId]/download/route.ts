import { requireUser } from "@/server/auth/guards";
import { workErrorResponse, PRIVATE_NO_STORE_HEADERS } from "@/server/works/http";
import { getWorkDownloadUrlForUser } from "@/server/works/service";

type WorkDownloadRouteProps = {
  params: Promise<{ workId: string }>;
};

export async function GET(_request: Request, { params }: WorkDownloadRouteProps) {
  try {
    const [currentUser, { workId }] = await Promise.all([requireUser(), params]);
    const signedUrl = await getWorkDownloadUrlForUser(currentUser.id, workId);
    return new Response(null, {
      status: 302,
      headers: {
        ...PRIVATE_NO_STORE_HEADERS,
        Location: signedUrl,
      },
    });
  } catch (error) {
    return workErrorResponse(error);
  }
}
