import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_CHECKIN_LATITUDE,
  DEFAULT_CHECKIN_LONGITUDE,
  MAX_VERIFY_PROBES,
  offsetCoordinates,
  parseRadiusMeters,
  parseVerifyDistance,
  solveCheckInCoordinates,
  verifyCheckInLocation,
  type CheckInVerification,
} from "@/lib/location";

const CENTER: [number, number] = [29.816706, 106.418752];
const RADIUS_METERS = 200;
const METERS_PER_DEGREE_LATITUDE = 111_320;

function distanceMeters(origin: [number, number], point: [number, number]) {
  const north = (point[0] - origin[0]) * METERS_PER_DEGREE_LATITUDE;
  const eastScale = METERS_PER_DEGREE_LATITUDE * Math.cos((origin[0] * Math.PI) / 180);
  const east = (point[1] - origin[1]) * eastScale;
  return Math.hypot(east, north);
}

function makeVerify(center = CENTER, radius = RADIUS_METERS, withDistance = true) {
  return async (latitude: number, longitude: number): Promise<CheckInVerification> => {
    const distance = distanceMeters(center, [latitude, longitude]);
    if (distance <= radius) return { isArea: true, tip: "当前在签到范围内", distanceMeters: null, distanceKind: null };
    if (!withDistance) {
      return { isArea: false, tip: "当前不在签到范围内", distanceMeters: null, distanceKind: null };
    }
    return {
      isArea: false,
      tip: `当前不在签到范围内，距离签到中心${distance.toFixed(1)}米，超出签到半径`,
      distanceMeters: distance,
      distanceKind: "distance",
    };
  };
}

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("半径与提示解析", () => {
  it("识别米、公里和纯数字半径", () => {
    expect(parseRadiusMeters("500米")).toBe(500);
    expect(parseRadiusMeters("0.5公里")).toBe(500);
    expect(parseRadiusMeters("2000")).toBe(2000);
    expect(parseRadiusMeters(100)).toBe(100);
    expect(parseRadiusMeters("米")).toBeNull();
    expect(parseRadiusMeters("0")).toBeNull();
    expect(parseRadiusMeters(null)).toBeNull();
  });

  it("提示里的超出距离优先于到中心距离", () => {
    expect(parseVerifyDistance("当前不在签到范围内，距离签到中心835.2米，超出签到半径35米")).toEqual({
      distanceKind: "excess",
      distanceMeters: 35,
    });
    expect(parseVerifyDistance("距离签到中心 120 米")).toEqual({
      distanceKind: "distance",
      distanceMeters: 120,
    });
    expect(parseVerifyDistance("当前在签到范围内")).toEqual({
      distanceKind: null,
      distanceMeters: null,
    });
  });

  it("东向偏移后纬度不变、经度变大", () => {
    const [latitude, longitude] = offsetCoordinates(...CENTER, 0, 100);
    expect(latitude).toBeGreaterThan(CENTER[0]);
    expect(longitude).toBeCloseTo(CENTER[1], 7);
    expect(distanceMeters(CENTER, [latitude, longitude])).toBeCloseTo(100, 0);
  });
});

describe("坐标反推", () => {
  it("起点在范围内时只探测一次", async () => {
    const verify = vi.fn(makeVerify());
    const result = await solveCheckInCoordinates(verify, CENTER[0], CENTER[1], RADIUS_METERS);
    expect(result.isArea).toBe(true);
    expect(result.probes).toBe(1);
    expect(result.adjusted).toBe(false);
    expect(verify).toHaveBeenCalledTimes(1);
  });

  it("从远处反推到范围内", async () => {
    const start = offsetCoordinates(...CENTER, 900, -700);
    const result = await solveCheckInCoordinates(verifyAt(), start[0], start[1], RADIUS_METERS, {
      fallbackOrigin: [DEFAULT_CHECKIN_LATITUDE, DEFAULT_CHECKIN_LONGITUDE],
    });
    expect(result.isArea).toBe(true);
    expect(result.adjusted).toBe(true);
    expect(distanceMeters(CENTER, [result.latitude, result.longitude])).toBeLessThanOrEqual(RADIUS_METERS);
    expect(result.probes).toBeLessThan(MAX_VERIFY_PROBES);
  });

  it("提示里没有距离时按八方向盲搜", async () => {
    const start = offsetCoordinates(...CENTER, 500, 0);
    const result = await solveCheckInCoordinates(
      makeVerify(CENTER, RADIUS_METERS, false),
      start[0],
      start[1],
      RADIUS_METERS,
      { fallbackOrigin: [DEFAULT_CHECKIN_LATITUDE, DEFAULT_CHECKIN_LONGITUDE] },
    );
    expect(result.isArea).toBe(true);
    expect(distanceMeters(CENTER, [result.latitude, result.longitude])).toBeLessThanOrEqual(RADIUS_METERS);
  });

  it("始终不在范围内时返回最近一次结果", async () => {
    const never = async (): Promise<CheckInVerification> => ({
      isArea: false,
      tip: "当前不在签到范围内，距离签到中心800米",
      distanceMeters: 800,
      distanceKind: "distance",
    });
    const start = offsetCoordinates(...CENTER, 3000, 3000);
    const result = await solveCheckInCoordinates(never, start[0], start[1], RADIUS_METERS);
    expect(result.isArea).toBe(false);
    expect(result.probes).toBeLessThanOrEqual(MAX_VERIFY_PROBES);
  });
});

function verifyAt(center = CENTER, radius = RADIUS_METERS) {
  return makeVerify(center, radius);
}

describe("verify 接口封装", () => {
  it("解析 isArea 与提示距离", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          code: 200,
          data: { isArea: false, tip: "当前不在签到范围内，距离签到中心 300 米" },
        }),
      ),
    );
    const result = await verifyCheckInLocation("token", "橘园十一舍", {
      latitude: 29.81,
      longitude: 106.41,
    });
    expect(result.isArea).toBe(false);
    expect(result.distanceMeters).toBe(300);
    expect(result.distanceKind).toBe("distance");
  });

  it("请求体带上签到地址与坐标", async () => {
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { mapData: Record<string, unknown> };
      expect(body.mapData.address).toBe("橘园十一舍");
      expect(body.mapData.latitude).toBe(29.81);
      expect(body.mapData.longitude).toBe(106.41);
      return jsonResponse({ code: 200, data: { isArea: true, tip: "当前在签到范围内" } });
    });
    vi.stubGlobal("fetch", fetchMock);

    await verifyCheckInLocation("token", "橘园十一舍", { latitude: 29.81, longitude: 106.41 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("401 时抛出 token 失效", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ message: "未登录" }, 401)));
    await expect(
      verifyCheckInLocation("token", "橘园十一舍", { latitude: 29.81, longitude: 106.41 }),
    ).rejects.toThrow(/token 已失效/);
  });

  it("响应缺少 isArea 时抛错", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ code: 200, data: {} })));
    await expect(
      verifyCheckInLocation("token", "橘园十一舍", { latitude: 29.81, longitude: 106.41 }),
    ).rejects.toThrow(/isArea/);
  });
});
