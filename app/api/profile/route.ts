import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import {
  withSessionUpdate,
  getLoginSession,
  SESSION_COOKIE,
} from "@/lib/session-store";
import { invalidateSession } from "@/lib/session-http";
import { getStudentProfile, isSwuUnauthorizedError } from "@/lib/swu";
import { serviceUnavailableResponse } from "@/lib/service-http";
import { isServiceEnabled } from "@/lib/service-status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isServiceEnabled()) return serviceUnavailableResponse();
  const cookieStore = await cookies();
  const session = await getLoginSession(cookieStore.get(SESSION_COOKIE)?.value);
  if (!session?.token || session.stage !== "authenticated") {
    return NextResponse.json({ message: "请重新登录" }, { status: 401 });
  }

  try {
    const profile = await withSessionUpdate(session, async (current) => {
      current.profile = await getStudentProfile(current.token!);
      return current.profile;
    });
    return NextResponse.json({ profile });
  } catch (error) {
    if (isSwuUnauthorizedError(error)) {
      await invalidateSession(request, session.id);
      return NextResponse.json({ message: "登录状态已失效，请重新登录" }, { status: 401 });
    }
    const message = error instanceof Error ? error.message : "信息刷新失败";
    return NextResponse.json({ message }, { status: 502 });
  }
}
