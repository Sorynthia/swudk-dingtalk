import { NextResponse } from "next/server";

import { isServiceEnabled } from "@/lib/service-status";
import { sessionConfigured } from "@/lib/session-store";

export const dynamic = "force-dynamic";

export function GET() {
  const ready = sessionConfigured();
  return NextResponse.json({
    status: ready ? "ok" : "error",
    serviceEnabled: isServiceEnabled(),
    sessionConfigured: ready,
    timestamp: new Date().toISOString(),
  }, { status: ready ? 200 : 503 });
}
