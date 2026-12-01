import { afterEach, describe, expect, it, vi } from "vitest";

import type { LoginSession } from "@/lib/session-store";

const endpoint = process.env.TEST_SESSION_REDIS_REST_URL;
const token = process.env.TEST_SESSION_REDIS_REST_TOKEN;

async function coldStart() {
  vi.stubGlobal("swuLoginSessions", undefined);
  vi.resetModules();
  return import("@/lib/session-store");
}

function qrSession() {
  return {
    stage: "waiting" as const, expiresAt: Date.now() + 120_000, message: "等待扫码",
    qrImage: "image", qrCode: "code", goto: "callback", appId: "test", cookies: [],
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("Vercel 未配置共享存储时明确报错", async () => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  const instance = await coldStart();
  await expect(instance.createLoginSession(qrSession())).rejects.toThrow("缺少共享会话配置");
});

// Point TEST_SESSION_REDIS_REST_* at a disposable Upstash-compatible REST endpoint.
// This exercises the real storage commands, including their Lua and TTL semantics.
describe.skipIf(!endpoint || !token)("独立实例的扫码会话", () => {
  async function start() {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", endpoint!);
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", token!);
    return (await coldStart()).createLoginSession(qrSession());
  }

  it("首个实例发码，第二个实例确认，第三个实例带同一 Cookie 读取并注销", async () => {
    const { id } = await start();
    const poller = await coldStart();
    const reader = await coldStart();
    try {
      const pending = await poller.getLoginSession(id);
      expect(pending?.qrCode).toBe("code");
      const profile = { studentId: "test-user", dormitory: null, updatedAt: new Date().toISOString() };
      await poller.withSessionUpdate(pending!, async (current) => {
        poller.authenticateSession(current, "test-token", profile);
      });
      expect(await reader.getLoginSession(id)).toMatchObject({ stage: "authenticated", token: "test-token", profile, qrCode: "" });
    } finally {
      await reader.deleteLoginSession(id);
    }
    expect(await poller.getLoginSession(id)).toBeUndefined();
  });

  it("并发确认只交换一次凭据，注销后未完成的请求不能恢复会话", async () => {
    const session = await start();
    const poller = await coldStart();
    const other = await coldStart();
    const started = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    const delayed = poller.withSessionUpdate(session, async (current: LoginSession) => {
      started.resolve();
      await finish.promise;
      current.stage = "scanned";
    });
    await started.promise;
    try {
      const duplicate = vi.fn();
      await expect(other.withSessionUpdate(session, duplicate)).rejects.toThrow("正在处理");
      expect(duplicate).not.toHaveBeenCalled();
      await other.deleteLoginSession(session.id);
    } finally {
      finish.resolve();
    }
    await expect(delayed).rejects.toThrow("已失效");
    expect(await other.getLoginSession(session.id)).toBeUndefined();
  });
});
