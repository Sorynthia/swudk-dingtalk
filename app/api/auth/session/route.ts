import { NextResponse } from "next/server";

import { guardRequest, invalidateSession, isSameOriginRequest, readSession } from "@/lib/session-http";
import { sessionPayload } from "@/lib/session-payload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const denied = guardRequest();
  if (denied) return denied;
  return NextResponse.json(await sessionPayload(await readSession()));
}

export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ message: "请求来源无效" }, { status: 403 });
  }
  await invalidateSession(request);
  return NextResponse.json({ stage: "unauthenticated" });
}
