import "server-only";

import { NextResponse } from "next/server";

import { guardRequest, invalidateSession, readSession } from "@/lib/session-http";
import type { LoginSession } from "@/lib/session-store";
import { isSwuUnauthorizedError } from "@/lib/swu";

type Authenticated = LoginSession & { token: string };

export async function authenticatedRoute(
  request: Request,
  fallback: string,
  action: (session: Authenticated) => Promise<unknown>,
) {
  const denied = guardRequest(request.method === "GET" ? undefined : request);
  if (denied) return denied;
  const session = await readSession();
  if (session?.stage !== "authenticated" || !session.token) {
    return NextResponse.json({ message: "请重新登录" }, { status: 401 });
  }

  try {
    return NextResponse.json(await action({ ...session, token: session.token }));
  } catch (error) {
    if (isSwuUnauthorizedError(error)) {
      await invalidateSession(request);
      return NextResponse.json({ message: "登录状态已失效，请重新登录" }, { status: 401 });
    }
    const message = error instanceof Error ? error.message : fallback;
    return NextResponse.json({ message }, { status: 502 });
  }
}
