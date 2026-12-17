import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  authenticateSession,
  createLoginSession,
  encodeSession,
  getLoginSession,
  getSessionCookieOptions,
  LOGIN_TTL_MS,
} from "@/lib/session-store";

const profile = {
  studentId: "20260001",
  dormitory: { address: "学生园区 1 舍", checkInRadius: "500 米", latitude: null, longitude: null },
  updatedAt: new Date().toISOString(),
};

function newSession(expiresAt = Date.now() + LOGIN_TTL_MS) {
  return createLoginSession({
    expiresAt,
    stage: "waiting",
    message: "等待扫码",
    qrImage: "data:image/png;base64,test",
    qrCode: "temporary-code",
    goto: "https://oapi.dingtalk.com/connect/oauth2/sns_authorize",
    appId: "temporary-app",
    cookies: [],
  });
}

describe("无状态加密会话", () => {
  beforeEach(() => {
    vi.stubEnv("SESSION_SECRET", randomBytes(32).toString("hex"));
    vi.stubEnv("VERCEL", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("不同实例只需同一密钥即可读取，图片不写入 Cookie", async () => {
    const session = newSession();
    session.qrImage = randomBytes(40000).toString("base64");
    const [value, tail] = encodeSession(session);
    expect(tail).toBe("");
    expect(value).not.toContain(session.qrCode);
    vi.resetModules();
    const other = await import("@/lib/session-store");
    expect(other.getLoginSession(value, session.id)).toEqual({ ...session, qrImage: "" });
  });

  it("认证后清除扫码数据，七天后失效", () => {
    const session = newSession();
    authenticateSession(session, "test-secret-token", profile);
    const [value] = encodeSession(session);
    expect(value).not.toContain("test-secret-token");
    expect(getLoginSession(value, session.id)).toMatchObject({
      stage: "authenticated", profile, token: "test-secret-token",
      qrCode: "", goto: "", qrImage: "", cookies: [],
    });
    session.expiresAt = Date.now() - 1;
    expect(getLoginSession(encodeSession(session)[0], session.id)).toBeUndefined();
  });

  it("过期二维码不再携带登录凭据，不能异步完成认证", () => {
    const session = newSession(Date.now() - 1);
    expect(getLoginSession(encodeSession(session)[0], session.id)).toMatchObject({
      stage: "expired", qrCode: "", message: "二维码已过期",
    });
    expect(() => authenticateSession(session, "test-token", profile)).toThrow("登录会话已失效");
  });

  it("篡改、退出后缺少绑定、换账号或轮换密钥均无法解密", () => {
    const session = newSession();
    const [value] = encodeSession(session);
    expect(encodeSession(session)[0]).not.toBe(value);
    expect(getLoginSession("X" + value, session.id)).toBeUndefined();
    expect(getLoginSession(value)).toBeUndefined();
    expect(getLoginSession(value, newSession().id)).toBeUndefined();
    vi.stubEnv("SESSION_SECRET", "b".repeat(64));
    expect(getLoginSession(value, session.id)).toBeUndefined();
    vi.stubEnv("SESSION_SECRET", "weak");
    expect(() => encodeSession(session)).toThrow("SESSION_SECRET");
  });

  it("分片有界，缺片时拒绝恢复，超限时明确报错", () => {
    const session = newSession();
    session.qrCode = randomBytes(3200).toString("base64url");
    const [value, tail] = encodeSession(session);
    expect(value.length).toBe(3500);
    expect(tail.length).toBeGreaterThan(0);
    expect(getLoginSession(value, session.id)).toBeUndefined();
    expect(getLoginSession(value, session.id, tail)).toEqual({ ...session, qrImage: "" });
    session.qrCode = randomBytes(8000).toString("base64url");
    expect(() => encodeSession(session)).toThrow("会话过大");
  });

  it("坐标超过六小时后失效，用户仍保持登录", () => {
    const session = newSession();
    authenticateSession(session, "test-token", profile);
    session.location = {
      latitude: 1, longitude: 2, isArea: true, probes: 1, adjusted: false,
      radius: null, tip: "", updatedAt: new Date(Date.now() - 21600000).toISOString(),
    };
    const restored = getLoginSession(encodeSession(session)[0], session.id);
    expect(restored?.stage).toBe("authenticated");
    expect(restored?.location).toBeUndefined();
  });

  it("本地 HTTP 可用，Vercel 强制 Secure", () => {
    const request = new Request("http://localhost/api/auth/qr");
    expect(getSessionCookieOptions(request).secure).toBe(false);
    expect(getSessionCookieOptions(new Request("https://example.com"))).toMatchObject({
      secure: true, httpOnly: true, sameSite: "lax", path: "/",
    });
    vi.stubEnv("VERCEL", "1");
    expect(getSessionCookieOptions(request).secure).toBe(true);
  });
});
