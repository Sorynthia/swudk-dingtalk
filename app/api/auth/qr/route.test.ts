import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  startDingTalkLogin: vi.fn(),
  readSession: vi.fn(),
  saveSession: vi.fn(),
}));

vi.mock("@/lib/dingtalk", () => ({ startDingTalkLogin: mocks.startDingTalkLogin }));
vi.mock("@/lib/session-http", () => ({
  guardRequest: vi.fn(),
  readSession: mocks.readSession,
  saveSession: mocks.saveSession,
}));

import { POST } from "@/app/api/auth/qr/route";

describe("二维码会话替换", () => {
  beforeEach(() => {
    process.env.SERVICE_ENABLED = "true";
    mocks.startDingTalkLogin.mockReset();
    mocks.readSession.mockReset();
    mocks.saveSession.mockReset();
  });

  it("已有有效二维码时直接复用会话", async () => {
    mocks.readSession.mockReturnValueOnce({
      stage: "waiting",
      message: "等待扫码",
      qrImage: "data:image/png;base64,existing",
      expiresAt: Date.now() + 60_000,
    });
    const response = await POST(new Request("http://localhost/api/auth/qr", {
      method: "POST",
      headers: { Origin: "http://localhost" },
    }));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      stage: "waiting",
      qrImage: "data:image/png;base64,existing",
    });
    expect(mocks.startDingTalkLogin).not.toHaveBeenCalled();
    expect(mocks.saveSession).not.toHaveBeenCalled();
  });

  it("二维码生成失败时保留原登录会话", async () => {
    mocks.startDingTalkLogin.mockRejectedValueOnce(new Error("上游不可用"));
    const response = await POST(new Request("http://localhost/api/auth/qr", {
      method: "POST",
      headers: { Origin: "http://localhost" },
    }));

    expect(response.status).toBe(502);
    expect(mocks.saveSession).not.toHaveBeenCalled();
  });

  it("二维码生成成功后才替换原会话", async () => {
    mocks.startDingTalkLogin.mockResolvedValueOnce({
      id: "new-session",
      stage: "waiting",
      message: "等待扫码",
      qrImage: "data:image/png;base64,test",
      expiresAt: Date.now() + 60_000,
    });
    const response = await POST(new Request("http://localhost/api/auth/qr", {
      method: "POST",
      headers: { Origin: "http://localhost" },
    }));

    expect(response.status).toBe(200);
    expect(mocks.saveSession).toHaveBeenCalledWith(expect.any(Request), expect.objectContaining({ id: "new-session" }), true);
  });
});
