import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { getLoginSession, withSessionUpdate, SESSION_COOKIE } from "@/lib/session-store";
import { invalidateSession } from "@/lib/session-http";
import { isSwuUnauthorizedError, locateCheckIn } from "@/lib/swu";
import { serviceUnavailableResponse } from "@/lib/service-http";
import { isServiceEnabled } from "@/lib/service-status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 反推签到坐标。
 *
 * 流程：取宿舍信息（地址 + 半径）→ 从登记坐标或内置起点开始调 verify → 反复修正坐标，
 * 直到 verify 判定落在签到范围内。返回坐标同时写进会话，签到提交只认这份坐标。
 */
export async function POST(request: Request) {
  if (!isServiceEnabled()) return serviceUnavailableResponse();
  const cookieStore = await cookies();
  const session = await getLoginSession(cookieStore.get(SESSION_COOKIE)?.value);
  if (!session?.token || session.stage !== "authenticated") {
    return NextResponse.json({ message: "请重新登录" }, { status: 401 });
  }

  try {
    const location = await withSessionUpdate(session, async (current) => {
      // 同一会话里的并发点击只跑一次反推，避免重复消耗 verify 次数。
      if (!current.locatePromise) {
        current.locatePromise = locateCheckIn(current.token!).finally(() => {
          current.locatePromise = undefined;
        });
      }
      const location = await current.locatePromise;
      current.location = location;
      return location;
    });
    return NextResponse.json({ location });
  } catch (error) {
    if (isSwuUnauthorizedError(error)) {
      await invalidateSession(request, session.id);
      return NextResponse.json({ message: "登录状态已失效，请重新登录" }, { status: 401 });
    }
    const message = error instanceof Error ? error.message : "反推签到坐标失败";
    return NextResponse.json({ message }, { status: 502 });
  }
}
