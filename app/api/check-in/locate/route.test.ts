import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CheckInLocation } from "@/lib/types";

const LOCATION: CheckInLocation = {
  latitude: 29.817001,
  longitude: 106.420002,
  isArea: true,
  tip: "当前在签到范围内",
  probes: 2,
  adjusted: true,
  radius: "500 米",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const mocks = vi.hoisted(() => ({
  session: {
    id: "session-id",
    stage: "authenticated",
    token: "test-token",
  },
  locateCheckIn: vi.fn(),
  invalidateSession: vi.fn(),
  saveSession: vi.fn(),
  isSwuUnauthorizedError: vi.fn<(value: unknown) => boolean>(() => false),
}));

vi.mock("@/lib/session-http", async (original) => ({
  ...await original<typeof import("@/lib/session-http")>(),
  readSession: vi.fn(async () => ({ ...mocks.session })),
  guardRequest: vi.fn(),
  invalidateSession: mocks.invalidateSession,
  saveSession: mocks.saveSession,
}));
vi.mock("@/lib/swu", () => ({
  locateCheckIn: mocks.locateCheckIn,
  isSwuUnauthorizedError: mocks.isSwuUnauthorizedError,
}));

import { POST } from "@/app/api/check-in/locate/route";

function request() {
  return new Request("http://localhost/api/check-in/locate", {
    method: "POST",
    headers: { Origin: "http://localhost" },
  });
}

describe("反推签到坐标接口", () => {
  beforeEach(() => {
    process.env.SERVICE_ENABLED = "true";
    mocks.locateCheckIn.mockReset();
    mocks.invalidateSession.mockReset();
    mocks.isSwuUnauthorizedError.mockReset();
    mocks.isSwuUnauthorizedError.mockReturnValue(false);
  });

  it("并发请求只反推一次，并把坐标写回会话", async () => {
    let resolveLocate: ((value: CheckInLocation) => void) | undefined;
    mocks.locateCheckIn.mockReturnValueOnce(
      new Promise<CheckInLocation>((resolve) => {
        resolveLocate = resolve;
      }),
    );

    const first = POST(request());
    const second = POST(request());
    await vi.waitFor(() => expect(mocks.locateCheckIn).toHaveBeenCalledTimes(1));
    resolveLocate?.(LOCATION);

    const responses = await Promise.all([first, second]);
    expect(await responses[0].json()).toEqual({ location: LOCATION });
    expect(await responses[1].json()).toEqual({ location: LOCATION });
    expect(mocks.saveSession).toHaveBeenCalledWith(expect.any(Request), expect.objectContaining({ location: LOCATION }));
  });

  it("反推返回未落在范围内时也如实返回结果", async () => {
    const outside: CheckInLocation = { ...LOCATION, isArea: false, tip: "距离签到中心 900 米" };
    mocks.locateCheckIn.mockResolvedValueOnce(outside);

    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ location: outside });
    expect(mocks.saveSession).toHaveBeenCalledWith(expect.any(Request), expect.objectContaining({ location: outside }));
  });

  it("上游认证失效时清除会话并返回 401", async () => {
    const error = new Error("token 已失效");
    mocks.locateCheckIn.mockRejectedValueOnce(error);
    mocks.isSwuUnauthorizedError.mockImplementationOnce((value) => value === error);

    const response = await POST(request());
    expect(response.status).toBe(401);
    expect(mocks.invalidateSession).toHaveBeenCalledWith(expect.any(Request));
  });

  it("其它失败返回 502 并带上原因", async () => {
    mocks.locateCheckIn.mockRejectedValueOnce(new Error("宿舍接口未返回签到地址"));

    const response = await POST(request());
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ message: "宿舍接口未返回签到地址" });
  });
});
