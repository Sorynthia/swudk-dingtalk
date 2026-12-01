import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { getLoginSession, SESSION_COOKIE } from "@/lib/session-store";
import { invalidateSession } from "@/lib/session-http";
import {
  getCheckInStatus,
  isSwuUnauthorizedError,
  submitCheckIn,
} from "@/lib/swu";
import { serviceUnavailableResponse } from "@/lib/service-http";
import { isServiceEnabled } from "@/lib/service-status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function getAuthenticatedSession() {
  const cookieStore = await cookies();
  const session = getLoginSession(cookieStore.get(SESSION_COOKIE)?.value);
  return session?.stage === "authenticated" && session.token ? session : undefined;
}

export async function GET(request: Request) {
  if (!isServiceEnabled()) return serviceUnavailableResponse();
  const session = await getAuthenticatedSession();
  if (!session?.token) return NextResponse.json({ message: "请重新登录" }, { status: 401 });

  try {
    const status = await getCheckInStatus(session.token);
    return NextResponse.json({ status, location: session.location });
  } catch (error) {
    if (isSwuUnauthorizedError(error)) {
      await invalidateSession(request, session.id);
      return NextResponse.json({ message: "登录状态已失效，请重新登录" }, { status: 401 });
    }
    const message = error instanceof Error ? error.message : "签到状态查询失败";
    return NextResponse.json({ message }, { status: 502 });
  }
}

export async function POST(request: Request) {
  if (!isServiceEnabled()) return serviceUnavailableResponse();
  const session = await getAuthenticatedSession();
  if (!session?.token) return NextResponse.json({ message: "请重新登录" }, { status: 401 });

  try {
    if (!session.checkInPromise) {
      // 只认会话里已反推并通过 verify 的坐标，没反推就不提交。
      session.checkInPromise = submitCheckIn(session.token, session.location).finally(() => {
        session.checkInPromise = undefined;
      });
    }
    const status = await session.checkInPromise;
    return NextResponse.json({ status });
  } catch (error) {
    if (isSwuUnauthorizedError(error)) {
      await invalidateSession(request, session.id);
      return NextResponse.json({ message: "登录状态已失效，请重新登录" }, { status: 401 });
    }
    const message = error instanceof Error ? error.message : "临时签到失败";
    return NextResponse.json({ message }, { status: 502 });
  }
}
