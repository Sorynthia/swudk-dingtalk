import "server-only";

import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";

import { deflateRawSync, inflateRawSync } from "node:zlib";

import type { CheckInLocation, LoginStage, StudentProfile } from "@/lib/types";

export const SESSION_COOKIE = "swu_portal_session";
export const LOGIN_TTL_MS = 2 * 60 * 1000;
const AUTHENTICATED_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface LoginCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  hostOnly: boolean;
  secure: boolean;
  expiresAt?: number;
}

export type LoginCookieStore = LoginCookie[];

export interface LoginSession {
  id: string;
  createdAt: number;
  expiresAt: number;
  stage: LoginStage;
  message: string;
  qrImage: string;
  qrCode: string;
  goto: string;
  appId: string;
  cookies: LoginCookieStore;
  token?: string;
  profile?: StudentProfile;
  location?: CheckInLocation;
  pollFailureCount?: number;
}

export function createLoginSession(initial: Omit<LoginSession, "id" | "createdAt">): LoginSession {
  return { ...initial, id: randomUUID(), createdAt: Date.now() };
}

export function clearPendingLoginData(session: LoginSession) {
  session.qrImage = "";
  session.qrCode = "";
  session.goto = "";
  session.appId = "";
  session.cookies.length = 0;
  session.pollFailureCount = undefined;
}

export function authenticateSession(session: LoginSession, token: string, profile: StudentProfile) {
  if (
    (session.stage !== "waiting" && session.stage !== "scanned")
    || session.expiresAt <= Date.now()
  ) {
    throw new Error("登录会话已失效");
  }
  session.stage = "authenticated";
  session.message = "登录成功";
  session.token = token;
  session.profile = profile;
  session.expiresAt = Date.now() + AUTHENTICATED_TTL_MS;
  clearPendingLoginData(session);
}

// 每个会话使用独立绑定标识，恢复时要求绑定和加密内容一致。
export const SESSION_BINDING = "swu_portal_binding";
export const SESSION_TAIL = "swu_portal_tail";
const CHUNK_SIZE = 3500;
const MAX_JSON_BYTES = 32 * 1024;
const LOCATION_TTL_MS = 6 * 60 * 60 * 1000;

export function sessionConfigured() {
  return (process.env.SESSION_SECRET?.trim().length ?? 0) >= 32;
}

function encryptionKey() {
  if (!sessionConfigured()) throw new Error("请配置至少 32 个字符的随机 SESSION_SECRET");
  return createHash("sha256").update(process.env.SESSION_SECRET!.trim()).digest();
}

function aad(binding: string) {
  return Buffer.from(`${SESSION_COOKIE}:v1:${binding}`);
}

export function encodeSession(session: LoginSession) {
  // PNG 可由短码重建，不能放入 Cookie。
  const data = Buffer.from(JSON.stringify({ ...session, qrImage: undefined }));
  if (data.length > MAX_JSON_BYTES) throw new Error("登录会话过大，请重新扫码");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(aad(session.id));
  const ciphertext = cipher.update(deflateRawSync(data));
  const value = Buffer.concat([iv, ciphertext, cipher.final(), cipher.getAuthTag()]).toString("base64url");
  if (value.length > CHUNK_SIZE * 2) throw new Error("登录会话过大，请重新扫码");
  return [value.slice(0, CHUNK_SIZE), value.slice(CHUNK_SIZE)] as const;
}

export function getLoginSession(value?: string, binding?: string, tail = ""): LoginSession | undefined {
  if (!value || !binding || !sessionConfigured() || binding.length !== 36
    || value.length > CHUNK_SIZE || tail.length > CHUNK_SIZE) return;
  try {
    const encoded = value + tail;
    const bytes = Buffer.from(encoded, "base64url");
    if (bytes.length <= 28 || bytes.toString("base64url") !== encoded) return;
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), bytes.subarray(0, 12));
    decipher.setAAD(aad(binding));
    decipher.setAuthTag(bytes.subarray(-16));
    const compressed = Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]);
    const data = inflateRawSync(compressed, { maxOutputLength: MAX_JSON_BYTES });
    const session: LoginSession = JSON.parse(data.toString());
    session.qrImage = "";
    if (session.id !== binding || !Number.isFinite(session.expiresAt)) return;
    if (session.expiresAt <= Date.now()) {
      if (session.stage !== "waiting" && session.stage !== "scanned") return;
      clearPendingLoginData(session);
      session.stage = "expired";
      session.message = "二维码已过期";
    }
    if (session.location && !(Date.parse(session.location.updatedAt) + LOCATION_TTL_MS > Date.now())) {
      delete session.location;
    }
    return session;
  } catch {
    // 旧格式、密钥轮换、缺失分片或认证失败均视为未登录。
    return undefined;
  }
}

export function getSessionCookieOptions(request: Request) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.VERCEL === "1" || new URL(request.url).protocol === "https:",
    path: "/",
    maxAge: (AUTHENTICATED_TTL_MS + LOGIN_TTL_MS) / 1000,
  };
}
