import "server-only";

import { randomUUID } from "node:crypto";

import type { LoginSession } from "@/lib/session-store";

function configuration() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) return { url, token };
  if (url || token || process.env.VERCEL === "1") {
    throw new Error("登录服务缺少共享会话配置，请配置 Upstash Redis 后重新部署");
  }
}

export function usesSharedSessions() {
  return Boolean(configuration());
}

async function command<T>(...args: (string | number)[]): Promise<T> {
  const config = configuration();
  if (!config) throw new Error("未配置共享会话存储");
  const response = await fetch(config.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("登录会话存储暂时不可用");
  const payload = await response.json();
  if (payload.error) throw new Error("登录会话存储操作失败");
  return payload.result as T;
}

const key = (id: string) => `swudk:session:{${id}}`;
const ttl = (session: LoginSession) => Math.max(1, session.expiresAt - Date.now());

export async function createSharedSession(session: LoginSession) {
  await command("SET", key(session.id), JSON.stringify(session), "PX", ttl(session));
}

export async function readSharedSession(id: string): Promise<LoginSession | undefined> {
  // GETEX without expiration options reads from the write region and preserves the TTL.
  const raw = await command<string | null>("GETEX", key(id));
  if (!raw) return undefined;
  const session: LoginSession = JSON.parse(raw);
  return session.expiresAt > Date.now() ? session : undefined;
}

export async function deleteSharedSession(id: string) {
  await command("DEL", key(id));
}

// Serialize upstream operations (in particular the one-time QR exchange). A late
// response can neither overwrite a newer writer nor restore a logged-out session.
export async function updateSharedSession<T>(id: string, action: (current: LoginSession) => Promise<T>) {
  const sessionKey = key(id);
  const lock = `${sessionKey}:lock`;
  const owner = randomUUID();
  const raw = await command<string | 0 | null>("EVAL", `
    local session = redis.call('get', KEYS[1])
    if not session then return false end
    if not redis.call('set', KEYS[2], ARGV[1], 'NX', 'PX', 120000) then return 0 end
    return session
  `, 2, sessionKey, lock, owner);
  if (raw === 0) throw new Error("会话正在处理中，请稍后再试");
  if (!raw) throw new Error("登录会话已失效");
  try {
    const current: LoginSession = JSON.parse(raw);
    if (current.expiresAt <= Date.now()) throw new Error("登录会话已失效");
    const result = await action(current);
    const saved = await command("EVAL", `
      if redis.call('get', KEYS[2]) ~= ARGV[1] then return false end
      redis.call('del', KEYS[2])
      return redis.call('set', KEYS[1], ARGV[2], 'XX', 'PX', ARGV[3])
    `, 2, sessionKey, lock, owner, JSON.stringify(current), ttl(current));
    if (!saved) throw new Error("登录会话已失效");
    return result;
  } catch (error) {
    await command("EVAL", `
      if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end
      return 0
    `, 1, lock, owner);
    throw error;
  }
}
