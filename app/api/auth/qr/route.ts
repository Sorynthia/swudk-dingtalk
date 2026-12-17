import { NextResponse } from "next/server";

import { startDingTalkLogin } from "@/lib/dingtalk";
import { acquireQueuedQrGenerationLease } from "@/lib/qr-rate-limit";
import { guardRequest, readSession, saveSession } from "@/lib/session-http";
import { sessionPayload } from "@/lib/session-payload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const denied = guardRequest(request);
  if (denied) return denied;
  const previous = await readSession();
  if (previous?.stage === "waiting" || previous?.stage === "scanned") {
    return NextResponse.json(await sessionPayload(previous));
  }
  const lease = acquireQueuedQrGenerationLease(request, previous?.id);
  try {
    if (!lease || !(await lease.ready)) {
      return NextResponse.json(
        { stage: "error", message: "扫码请求较多，请稍后重试" },
        { status: 429, headers: { "Retry-After": "10" } },
      );
    }
    const session = await startDingTalkLogin();
    await saveSession(request, session, true);
    return NextResponse.json(await sessionPayload(session));
  } catch (error) {
    const message = error instanceof Error ? error.message : "二维码生成失败";
    return NextResponse.json({ stage: "error", message }, { status: 502 });
  } finally {
    lease?.release();
  }
}
