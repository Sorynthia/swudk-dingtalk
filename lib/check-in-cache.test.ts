import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CHECKIN_CACHE_KEY,
  CHECKIN_CACHE_TTL_MS,
  clearCachedLocation,
  readCachedLocation,
  saveCachedLocation,
} from "@/lib/check-in-cache";
import type { CheckInLocation } from "@/lib/types";

const LOCATION: CheckInLocation = {
  latitude: 29.817001,
  longitude: 106.420002,
  isArea: true,
  tip: "当前在签到范围内",
  probes: 3,
  adjusted: true,
  radius: "500 米",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

class MemoryStorage {
  private store = new Map<string, string>();

  getItem(key: string) {
    return this.store.has(key) ? (this.store.get(key) as string) : null;
  }

  setItem(key: string, value: string) {
    this.store.set(key, value);
  }

  removeItem(key: string) {
    this.store.delete(key);
  }

  clear() {
    this.store.clear();
  }
}

describe("反推坐标的 localStorage 缓存", () => {
  beforeEach(() => {
    vi.stubGlobal("window", { localStorage: new MemoryStorage() });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("同账号同地址能读回缓存的坐标", () => {
    saveCachedLocation({ studentId: "20260001", address: "橘园十一舍", location: LOCATION });
    expect(readCachedLocation("20260001", "橘园十一舍")).toEqual(LOCATION);
  });

  it("换账号读不到别人的坐标", () => {
    saveCachedLocation({ studentId: "20260001", address: "橘园十一舍", location: LOCATION });
    expect(readCachedLocation("20260002", "橘园十一舍")).toBeUndefined();
  });

  it("地址变了缓存失效", () => {
    saveCachedLocation({ studentId: "20260001", address: "橘园十一舍", location: LOCATION });
    expect(readCachedLocation("20260001", "橘园十二舍")).toBeUndefined();
  });

  it("超过有效期后失效", () => {
    saveCachedLocation({ studentId: "20260001", address: "橘园十一舍", location: LOCATION });
    const later = Date.now() + CHECKIN_CACHE_TTL_MS + 1000;
    expect(readCachedLocation("20260001", "橘园十一舍", later)).toBeUndefined();
    expect(readCachedLocation("20260001", "橘园十一舍", Date.now() + 1000)).toEqual(LOCATION);
  });

  it("清除后读不到", () => {
    saveCachedLocation({ studentId: "20260001", address: "橘园十一舍", location: LOCATION });
    clearCachedLocation();
    expect(readCachedLocation("20260001", "橘园十一舍")).toBeUndefined();
  });

  it("缓存内容损坏时当作没有", () => {
    window.localStorage.setItem(CHECKIN_CACHE_KEY, "{not json");
    expect(readCachedLocation("20260001", "橘园十一舍")).toBeUndefined();
  });

  it("浏览器禁止读取存储时仍能进入登录后的页面", () => {
    vi.spyOn(window.localStorage, "getItem").mockImplementation(() => { throw new Error("access denied"); });
    expect(readCachedLocation("20260001", null)).toBeUndefined();
  });

  it("没有 window 时读写都不抛错", () => {
    vi.unstubAllGlobals();
    expect(() =>
      saveCachedLocation({ studentId: "20260001", address: "橘园十一舍", location: LOCATION }),
    ).not.toThrow();
    expect(readCachedLocation("20260001", "橘园十一舍")).toBeUndefined();
    expect(() => clearCachedLocation()).not.toThrow();
  });
});
