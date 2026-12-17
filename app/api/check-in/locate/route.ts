import { authenticatedRoute } from "@/lib/authenticated-route";
import { saveSession, singleFlight } from "@/lib/session-http";
import { locateCheckIn } from "@/lib/swu";
import type { CheckInLocation } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const locate = singleFlight<CheckInLocation>();

export async function POST(request: Request) {
  return authenticatedRoute(request, "反推签到坐标失败", async (session) => {
    const location = await locate(session.id, () => locateCheckIn(session.token));
    session.location = location;
    await saveSession(request, session);
    return { location };
  });
}
