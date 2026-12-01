"use client";

import type { CheckInLocation } from "@/lib/types";

/**
 * 反推坐标的浏览器缓存。
 *
 * 反推要连打多次 verify，刷新页面不该让用户重新跑一遍；但缓存必须是可失效的：
 * 换了账号、换了签到地址、或者过了有效期，就必须丢掉重算。
 */
export const CHECKIN_CACHE_KEY = "swudk.checkin.location.v1";

/** 缓存有效期：签到窗口按天算，超过半天基本该重算。 */
export const CHECKIN_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export interface CachedCheckInLocation {
  studentId: string;
  address: string | null;
  location: CheckInLocation;
  savedAt: number;
}

function storage(): Storage | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function saveCachedLocation(entry: Omit<CachedCheckInLocation, "savedAt">) {
  const target = storage();
  if (!target) return;
  try {
    target.setItem(
      CHECKIN_CACHE_KEY,
      JSON.stringify({ ...entry, savedAt: Date.now() } satisfies CachedCheckInLocation),
    );
  } catch {
    // 隐私模式或配额写满时忽略：缓存只是优化，不影响签到。
  }
}

export function readCachedLocation(
  studentId: string,
  address: string | null,
  now = Date.now(),
): CheckInLocation | undefined {
  const target = storage();
  if (!target) return undefined;
  try {
    const raw = target.getItem(CHECKIN_CACHE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Partial<CachedCheckInLocation>;
    if (parsed.studentId !== studentId) return undefined;
    if ((parsed.address ?? null) !== (address ?? null)) return undefined;
    if (typeof parsed.savedAt !== "number" || now - parsed.savedAt > CHECKIN_CACHE_TTL_MS) {
      return undefined;
    }
    const location = parsed.location;
    if (!location || typeof location.latitude !== "number" || typeof location.longitude !== "number") {
      return undefined;
    }
    return location;
  } catch {
    return undefined;
  }
}

export function clearCachedLocation() {
  const target = storage();
  if (!target) return;
  try {
    target.removeItem(CHECKIN_CACHE_KEY);
  } catch {
    // 忽略：清不掉也不影响后续写入。
  }
}
