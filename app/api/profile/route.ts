import { authenticatedRoute } from "@/lib/authenticated-route";
import { saveSession } from "@/lib/session-http";
import { getStudentProfile } from "@/lib/swu";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return authenticatedRoute(request, "信息刷新失败", async (session) => {
    const profile = await getStudentProfile(session.token);
    if (profile.studentId !== session.profile?.studentId ||
        profile.dormitory?.address !== session.profile.dormitory?.address ||
        profile.dormitory?.checkInRadius !== session.profile.dormitory?.checkInRadius) {
      delete session.location;
    }
    session.profile = profile;
    await saveSession(request, session);
    return { profile, location: session.location };
  });
}
