import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { pollDingTalkLogin } from "@/lib/dingtalk";
import { getLoginSession, withSessionUpdate, SESSION_COOKIE } from "@/lib/session-store";
import { serviceUnavailableResponse } from "@/lib/service-http";
import { isServiceEnabled } from "@/lib/service-status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!isServiceEnabled()) return serviceUnavailableResponse();
  const cookieStore = await cookies();
  const session = await getLoginSession(cookieStore.get(SESSION_COOKIE)?.value);
  if (!session) {
    return NextResponse.json(
      { stage: "unauthenticated", message: "登录会话不存在或已过期" },
      { status: 401 },
    );
  }

  if (session.stage !== "waiting" && session.stage !== "scanned") {
    return NextResponse.json({ stage: session.stage, message: session.message, profile: session.profile });
  }
  try {
    return NextResponse.json(await withSessionUpdate(session, pollDingTalkLogin));
  } catch {
    // Keep the pending QR while another instance finishes exchanging the ticket.
    return NextResponse.json({ message: "登录状态暂时不可用" }, { status: 503 });
  }
}
