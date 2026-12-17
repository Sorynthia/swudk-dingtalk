import { authenticatedRoute } from "@/lib/authenticated-route";
import { singleFlight } from "@/lib/session-http";
import { getCheckInStatus, submitCheckIn } from "@/lib/swu";
import type { CheckInStatus } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const submit = singleFlight<CheckInStatus>();

export async function GET(request: Request) {
  return authenticatedRoute(request, "签到状态查询失败", async (session) => ({
    status: await getCheckInStatus(session.token),
    location: session.location,
  }));
}

export async function POST(request: Request) {
  return authenticatedRoute(request, "临时签到失败", async (session) => ({
    status: await submit(session.id, () => submitCheckIn(session.token, session.location)),
    location: session.location,
  }));
}
