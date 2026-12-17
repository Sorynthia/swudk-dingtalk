import "server-only";

import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import {
  encodeSession, getLoginSession, getSessionCookieOptions, type LoginSession,
  SESSION_BINDING, SESSION_COOKIE, SESSION_TAIL, sessionConfigured,
} from "@/lib/session-store";
import { serviceUnavailableResponse } from "@/lib/service-http";
import { isServiceEnabled } from "@/lib/service-status";

export function isSameOriginRequest(request: Request) {
  const origin = request.headers.get("origin") || request.headers.get("referer");
  if (!origin) return false;
  try {
    const target = new URL(request.url);
    const host = request.headers.get("host");
    if (host) target.host = host;
    return new URL(origin).origin === target.origin;
  } catch {
    return false;
  }
}

export function guardRequest(request?: Request) {
  if (!isServiceEnabled()) return serviceUnavailableResponse();
  if (!sessionConfigured()) {
    return NextResponse.json({ message: "会话服务尚未配置" }, { status: 503 });
  }
  if (request && !isSameOriginRequest(request)) {
    return NextResponse.json({ message: "请求来源无效" }, { status: 403 });
  }
}

export async function readSession() {
  const jar = await cookies();
  return getLoginSession(
    jar.get(SESSION_COOKIE)?.value,
    jar.get(SESSION_BINDING)?.value,
    jar.get(SESSION_TAIL)?.value,
  );
}

export async function saveSession(request: Request, session: LoginSession, create = false) {
  const [value, tail] = encodeSession(session);
  const jar = await cookies();
  const options = getSessionCookieOptions(request);
  const maxAge = Math.max(0, Math.ceil((session.expiresAt - Date.now()) / 1000));
  if (create) jar.set(SESSION_BINDING, session.id, options);
  jar.set(SESSION_COOKIE, value, { ...options, maxAge });
  if (tail || jar.get(SESSION_TAIL)) {
    jar.set(SESSION_TAIL, tail, { ...options, maxAge: tail ? maxAge : 0 });
  }
}

export async function invalidateSession(request: Request) {
  const jar = await cookies();
  const options = { ...getSessionCookieOptions(request), maxAge: 0 };
  for (const name of [SESSION_BINDING, SESSION_COOKIE, SESSION_TAIL]) jar.set(name, "", options);
}

// 仅合并本实例中同时进行的请求，完成后立即释放，跨请求恢复只使用 Cookie。
export function singleFlight<T>() {
  const active = new Map<string, Promise<T>>();
  return (key: string, run: () => Promise<T>) => {
    const current = active.get(key);
    if (current) return current;
    const operation = run().finally(() => active.delete(key));
    active.set(key, operation);
    return operation;
  };
}
