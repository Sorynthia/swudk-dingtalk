import { NextResponse } from "next/server";

import { pollDingTalkLogin } from "@/lib/dingtalk";
import { guardRequest, readSession, saveSession, singleFlight } from "@/lib/session-http";
import type { LoginSession } from "@/lib/session-store";
import type { SessionPayload } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const poll = singleFlight<{ updated: LoginSession; payload: SessionPayload }>();

export async function GET(request: Request) {
  // Polling contacts DingTalk and may persist an updated login session cookie,
  // so this GET still needs the same-origin check used by other stateful routes.
  const denied = guardRequest(request);
  if (denied) return denied;
  const session = await readSession();
  if (!session) {
    return NextResponse.json(
      { stage: "unauthenticated", message: "登录会话不存在或已过期" },
      { status: 401 },
    );
  }
  const previous = JSON.stringify({
    stage: session.stage, message: session.message, expiresAt: session.expiresAt,
    qrCode: session.qrCode, goto: session.goto, appId: session.appId,
    cookies: session.cookies, token: session.token, profile: session.profile,
    location: session.location, pollFailureCount: session.pollFailureCount,
  });
  const { updated, payload } = await poll(session.id, async () => {
    const payload = await pollDingTalkLogin(session);
    return { updated: session, payload };
  });
  if (previous !== JSON.stringify({
    stage: updated.stage, message: updated.message, expiresAt: updated.expiresAt,
    qrCode: updated.qrCode, goto: updated.goto, appId: updated.appId,
    cookies: updated.cookies, token: updated.token, profile: updated.profile,
    location: updated.location, pollFailureCount: updated.pollFailureCount,
  })) {
    try {
      await saveSession(request, updated);
    } catch {
      return NextResponse.json({ stage: "error", message: "会话保存失败，请重新扫码" }, { status: 502 });
    }
  }
  return NextResponse.json(payload);
}
