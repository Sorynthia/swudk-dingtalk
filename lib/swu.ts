import "server-only";

import {
  DEFAULT_CHECKIN_LATITUDE,
  DEFAULT_CHECKIN_LONGITUDE,
  parseRadiusMeters,
  solveCheckInCoordinates,
  verifyCheckInLocation,
} from "@/lib/location";
import type { ApiRecord, CheckInLocation, CheckInStatus, StudentProfile } from "@/lib/types";

const USER_URL = "https://of.swu.edu.cn/gateway/fighter-middle/api/auth/user?appType=fighter-portal";
const DORMITORY_URL = "https://of.swu.edu.cn/gateway/fighter-baida/api/cqlc/getDormitory";
const TRANSITION_URL = "https://of.swu.edu.cn/gateway/fighter-baida/api/cqtj/getTransitionByToday";
const LEAVE_URL = "https://of.swu.edu.cn/gateway/fighter-baida/api/xsqjxj/listSelfLeaveData";
const LEAVE_PAGE_SIZE = 100;
const MAX_LEAVE_PAGES = 20;
const CHECK_IN_URL = "https://of.swu.edu.cn/gateway/fighter-baida/api/form-instance/save";

interface UserResponse extends DataResponse {
  data?: {
    subject?: {
      username?: string;
    };
  };
}

interface DataResponse {
  data?: unknown;
  code?: string | number;
  status?: string | number;
  success?: boolean | string | number;
  result?: boolean | string | number;
  ok?: boolean | string | number;
  message?: string;
  msg?: string;
  error?: string;
  exceptionMsg?: string;
}

interface CheckInContext {
  status: CheckInStatus;
  task?: ApiRecord;
}

const SUCCESS_CODES = new Set(["0", "200", "20000", "00000", "success", "ok", "true"]);
const RETRYABLE_HTTP_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

function isRetryableNetworkError(error: unknown) {
  return error instanceof TypeError
    || (error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError"));
}

export class SwuUnauthorizedError extends Error {
  constructor(message = "校内登录状态已失效") {
    super(message);
    this.name = "SwuUnauthorizedError";
  }
}

export function isSwuUnauthorizedError(error: unknown): error is SwuUnauthorizedError {
  return error instanceof SwuUnauthorizedError;
}

function asRecord(value: unknown): ApiRecord | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as ApiRecord)
    : null;
}

function numericCoordinate(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** 宿舍接口的 columnList；非数组时返回空列表。 */
function dormitoryColumns(dormitory: ApiRecord | null): ApiRecord[] {
  if (!dormitory || !Array.isArray(dormitory.columnList)) return [];
  return dormitory.columnList.map(asRecord).filter((column) => column !== null);
}

const RADIUS_LIKE = /[米mM]$|公里|千米|km/i;

interface ParsedDormitory {
  address: string | null;
  checkInRadius: string | null;
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number | null;
  /** verify 与提交共用的地图字段（netType / cityAdCode 等）。 */
  mapProfile: ApiRecord;
}

/**
 * 按 prop 解析 columnList。
 *
 * 列数和顺序都不固定：常见是 qsqddd 地址 + qdbj 半径两列，坐标列（qddz 或其他）有就带上。
 * 早期实现按下标取（columns[1] 当地址、columns[2] 当半径），遇到两列结构会把半径当成
 * 地址、半径变 null，这里统一改成按 prop 定位，只在没有 prop 标记时才按顺序兜底。
 */
function parseDormitoryColumns(columns: ApiRecord[]): ParsedDormitory {
  const pick = (prop: string) => columns.find((column) => String(column.prop) === prop);

  const addressFromProp = pullText(pick("qsqddd")?.value);
  const addressFallback = columns
    .map((column) => pullText(column.value))
    .find((value) => value !== null && !RADIUS_LIKE.test(value));
  const address = addressFromProp ?? addressFallback ?? null;

  const radiusFromProp = pullText(pick("qdbj")?.value);
  // 没有 qdbj 标记时按抓包顺序兜底：剩下那列就是半径（可能是 "500" 这种纯数字）。
  const radiusCandidates = columns
    .map((column) => pullText(column.value))
    .filter((value) => value !== null && value !== address);
  const checkInRadius =
    radiusFromProp ?? (radiusCandidates.length > 0 ? radiusCandidates[radiusCandidates.length - 1] : null);

  const locationColumn = columns.find(
    (column) =>
      numericCoordinate(column.latitude) !== null && numericCoordinate(column.longitude) !== null,
  );
  const latitude = locationColumn ? numericCoordinate(locationColumn.latitude) : null;
  const longitude = locationColumn ? numericCoordinate(locationColumn.longitude) : null;

  const mapProfile: ApiRecord = {};
  if (locationColumn) {
    for (const key of [
      "netType",
      "operatorType",
      "imei",
      "provider",
      "isFromMock",
      "isGpsEnabled",
      "isWifiEnabled",
      "isMobileEnabled",
      "isOffset",
      "cityAdCode",
      "districtAdCode",
    ]) {
      if (locationColumn[key] !== undefined && locationColumn[key] !== null) {
        mapProfile[key] = locationColumn[key];
      }
    }
  }

  return {
    address,
    checkInRadius,
    latitude,
    longitude,
    radiusMeters: parseRadiusMeters(checkInRadius),
    mapProfile,
  };
}

function pullText(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

async function fetchJson<T>(
  url: string,
  token: string,
  init?: RequestInit,
  options: { retry?: boolean } = {},
): Promise<T> {
  for (let attempt = 0; attempt < (options.retry ? 2 : 1); attempt += 1) {
    try {
      const response = await fetch(url, {
        ...init,
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
        headers: {
          "fighter-auth-token": token,
          ...init?.headers,
        },
      });

      if (response.status === 401 || response.status === 403) {
        throw new SwuUnauthorizedError();
      }
      if (!response.ok) {
        if (options.retry && attempt === 0 && RETRYABLE_HTTP_STATUS.has(response.status)) {
          continue;
        }
        throw new Error(`校内服务请求失败（HTTP ${response.status}）`);
      }

      try {
        return (await response.json()) as T;
      } catch {
        throw new Error("校内服务返回了无法解析的数据");
      }
    } catch (error) {
      if (error instanceof SwuUnauthorizedError) throw error;
      if (options.retry && attempt === 0 && isRetryableNetworkError(error)) continue;
      throw error;
    }
  }
  throw new Error("校内服务请求失败");
}

function isFailedResult(value: unknown) {
  return value === false
    || (typeof value === "number" && value === 0)
    || (typeof value === "string" && /^(false|0|fail|failed|error)$/i.test(value.trim()));
}

function readResponseMessage(payload: DataResponse) {
  for (const key of ["message", "msg", "error", "exceptionMsg"] as const) {
    const value = payload[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function assertBusinessSuccess(payload: DataResponse, context: string) {
  const message = readResponseMessage(payload);
  const data = asRecord(payload.data);
  const codeValue = payload.code ?? payload.status ?? data?.code ?? data?.status;
  const code = codeValue === undefined ? undefined : String(codeValue).trim().toLowerCase();
  const explicitResult = payload.success ?? payload.result ?? payload.ok
    ?? data?.success ?? data?.result ?? data?.ok;
  const failedCode = code !== undefined && !SUCCESS_CODES.has(code);
  const failedResult = isFailedResult(explicitResult);
  const hasSuccessSignal = explicitResult === true
    || (typeof explicitResult === "string" && /^(success|ok|true)$/i.test(explicitResult.trim()))
    || (code !== undefined && SUCCESS_CODES.has(code));
  const failed = failedCode || failedResult || (!hasSuccessSignal && payload.data === undefined && Boolean(message));
  if (failed && (code === "401" || code === "403" || /登录|认证|token/i.test(message))) {
    throw new SwuUnauthorizedError(message || undefined);
  }
  if (failed) {
    throw new Error(message || `${context}失败（业务码 ${codeValue ?? "未知"}）`);
  }
}

function recordsFrom(payload: DataResponse) {
  const data = asRecord(payload.data);
  return Array.isArray(data?.records) ? data.records.map(asRecord).filter((record) => record !== null) : [];
}

function parseChinaTime(value: unknown) {
  if (typeof value !== "string") return undefined;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/);
  if (!match) return undefined;
  return new Date(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:00+08:00`);
}

function formatChinaDate(now = new Date()) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(now)
    .replaceAll("/", "-");
}

function normalizeCheckInWindow(value: unknown): [string, string] | undefined {
  if (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((part) => typeof part === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(part))
  ) return [value[0] as string, value[1] as string];
  if (typeof value === "string") {
    const parts = value.match(/([01]\d|2[0-3]):[0-5]\d/g);
    if (parts?.length === 2) return [parts[0], parts[1]];
  }
  return undefined;
}

function isWithinChinaTimeWindow(window: [string, string], now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Shanghai",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const minute = Number(parts.find((part) => part.type === "minute")?.value);
  const currentMinutes = hour * 60 + minute;
  const toMinutes = (value: string) => {
    const [windowHour, windowMinute] = value.split(":").map(Number);
    return windowHour * 60 + windowMinute;
  };
  const start = toMinutes(window[0]);
  const end = toMinutes(window[1]);
  return start <= end
    ? start <= currentMinutes && currentMinutes <= end
    : currentMinutes >= start || currentMinutes <= end;
}

async function getDormitory(token: string) {
  const payload = await fetchJson<DataResponse>(DORMITORY_URL, token, {
    method: "POST",
    headers: { "Content-Type": "application/json;charset=UTF-8" },
    body: "{}",
  }, { retry: true });
  assertBusinessSuccess(payload, "住宿信息查询");
  return asRecord(payload.data);
}

async function hasActiveApprovedLeave(token: string, now: Date) {
  for (let pageNum = 1; pageNum <= MAX_LEAVE_PAGES; pageNum += 1) {
    const url = new URL(LEAVE_URL);
    url.searchParams.set("pageNum", String(pageNum));
    url.searchParams.set("pageSize", String(LEAVE_PAGE_SIZE));
    const payload = await fetchJson<DataResponse>(url.toString(), token, undefined, { retry: true });
    assertBusinessSuccess(payload, "请假信息查询");
    const records = recordsFrom(payload);
    const active = records.some((leave) => {
      if (leave.lcztmc !== "已同意") return false;
      const startTime = parseChinaTime(leave.kssj);
      const endTime = parseChinaTime(leave.jssj);
      return Boolean(startTime && endTime && startTime <= now && now <= endTime);
    });
    if (active) return true;
    if (records.length < LEAVE_PAGE_SIZE) return false;
  }
  throw new Error("请假记录过多，无法完整确认今日状态");
}

async function getTodayCheckInContext(token: string): Promise<CheckInContext> {
  const now = new Date();
  const [leaveResult, transitionResult] = await Promise.allSettled([
    hasActiveApprovedLeave(token, now),
    fetchJson<DataResponse>(TRANSITION_URL, token, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
      body: new URLSearchParams({ pageNum: "1", pageSize: "1" }),
    }, { retry: true }),
  ]);
  if (leaveResult.status === "rejected") throw leaveResult.reason;
  if (leaveResult.value) {
    return { status: { state: "on_leave", message: "当前处于已批准的请假时段，无需签到" } };
  }
  if (transitionResult.status === "rejected") throw transitionResult.reason;
  const transitionPayload = transitionResult.value;
  assertBusinessSuccess(transitionPayload, "签到状态查询");
  const task = recordsFrom(transitionPayload)[0];
  if (!task) {
    return { status: { state: "not_required", message: "今日暂无临时签到任务" } };
  }
  const taskState = typeof task.qdzt === "string" ? task.qdzt.trim() : task.qdzt;
  if (taskState === "已签到") {
    return { status: { state: "checked_in", message: "今日临时签到已完成" }, task };
  }
  if (taskState !== "\u672a\u7b7e\u5230" && taskState !== "\u8fdb\u884c\u4e2d") {
    const displayState = typeof taskState === "string" && taskState ? taskState : "未知";
    return {
      status: { state: "unavailable", message: `当前签到任务状态为“${displayState}”，不可提交` },
      task,
    };
  }
  const checkInWindow = normalizeCheckInWindow(task.qdsj);
  if (!checkInWindow) {
    return {
      status: { state: "unavailable", message: "签到任务缺少有效的开放时间，不可提交" },
      task,
    };
  }
  if (!isWithinChinaTimeWindow(checkInWindow)) {
    return {
      status: {
        state: "unavailable",
        message: `签到开放时间为 ${checkInWindow[0]}–${checkInWindow[1]}`,
      },
      task,
    };
  }
  return { status: { state: "available", message: "当前可以进行临时签到" }, task };
}

function requireString(value: unknown, message: string) {
  if (typeof value !== "string" || !value.trim()) throw new Error(message);
  return value.trim();
}

function requireStringOrNumber(value: unknown, message: string) {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  throw new Error(message);
}

function optionalStringOrNumber(value: unknown, fallback: string | number) {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return fallback;
}

function optionalBoolean(value: unknown, fallback: boolean) {
  return typeof value === "boolean" ? value : fallback;
}

function isAlreadyCheckedInError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /已签到|已经签到|重复签到|今日[^。\n]{0,12}签到|already\s*(checked|signed)|duplicate/i.test(message);
}

async function confirmCheckIn(token: string) {
  const delays = [0, 300, 600, 1_000];
  for (let attempt = 0; attempt < delays.length; attempt += 1) {
    if (delays[attempt] > 0) {
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    }
    try {
      const confirmed = await getTodayCheckInContext(token);
      if (confirmed.status.state === "checked_in") return true;
    } catch (error) {
      if (isSwuUnauthorizedError(error)) throw error;
    }
  }
  return false;
}

export async function getStudentProfile(token: string): Promise<StudentProfile> {
  const [userPayload, dormitory] = await Promise.all([
    fetchJson<UserResponse>(USER_URL, token, undefined, { retry: true }),
    getDormitory(token),
  ]);

  const studentId = userPayload.data?.subject?.username;
  assertBusinessSuccess(userPayload, "学生信息查询");
  if (!studentId) {
    throw new Error("校内服务未返回学号");
  }

  const parsed = parseDormitoryColumns(dormitoryColumns(dormitory));
  return {
    studentId,
    dormitory: dormitory
      ? {
        address: parsed.address,
        checkInRadius: parsed.checkInRadius,
        latitude: parsed.latitude,
        longitude: parsed.longitude,
      }
      : null,
    updatedAt: new Date().toISOString(),
  };
}

export async function getCheckInStatus(token: string) {
  return (await getTodayCheckInContext(token)).status;
}

/**
 * 反推签到坐标：从宿舍接口给的坐标（没有就用内置默认起点）开始调 verify，直到落进签到范围。
 * 前端必须拿到 isArea 为真的坐标才允许点签到。
 */
export async function locateCheckIn(token: string): Promise<CheckInLocation> {
  const dormitory = await getDormitory(token);
  const parsed = parseDormitoryColumns(dormitoryColumns(dormitory));
  const address = requireString(parsed.address, "住宿信息缺少签到地址");
  if (parsed.radiusMeters === null) throw new Error("住宿信息缺少有效签到半径");

  // 登记坐标合法才拿来当反推起点，否则直接用内置默认起点。
  const usableStart =
    parsed.latitude !== null &&
    parsed.longitude !== null &&
    Math.abs(parsed.latitude) <= 90 &&
    Math.abs(parsed.longitude) <= 180;
  const start: [number, number] = usableStart
    ? [parsed.latitude as number, parsed.longitude as number]
    : [DEFAULT_CHECKIN_LATITUDE, DEFAULT_CHECKIN_LONGITUDE];

  const verify = (latitude: number, longitude: number) =>
    verifyCheckInLocation(token, address, {
      ...parsed.mapProfile,
      latitude,
      longitude,
    });

  const solved = await solveCheckInCoordinates(verify, start[0], start[1], parsed.radiusMeters, {
    fallbackOrigin: [DEFAULT_CHECKIN_LATITUDE, DEFAULT_CHECKIN_LONGITUDE],
  });

  return {
    latitude: solved.latitude,
    longitude: solved.longitude,
    isArea: solved.isArea,
    tip: solved.tip,
    probes: solved.probes,
    adjusted: solved.adjusted,
    radius: parsed.checkInRadius,
    updatedAt: new Date().toISOString(),
  };
}

export async function submitCheckIn(
  token: string,
  location?: CheckInLocation,
): Promise<CheckInStatus> {
  const context = await getTodayCheckInContext(token);
  if (context.status.state !== "available" || !context.task) return context.status;
  if (!location) {
    return { state: "unavailable", message: "请先反推签到坐标，确认在签到范围内后再签到" };
  }
  if (!location.isArea) {
    return { state: "unavailable", message: `签到坐标未落在范围内：${location.tip}` };
  }

  const formId = requireString(context.task.formId, "签到任务缺少 formId");
  const taskId = requireString(context.task.id, "签到任务缺少 id");
  const checkInWindow = normalizeCheckInWindow(context.task.qdsj);
  if (!checkInWindow) throw new Error("签到任务缺少有效的开放时间");
  const [userPayload, dormitory] = await Promise.all([
    fetchJson<UserResponse>(USER_URL, token, undefined, { retry: true }),
    getDormitory(token),
  ]);
  assertBusinessSuccess(userPayload, "学生信息查询");
  const studentId = requireString(userPayload.data?.subject?.username, "校内服务未返回学号");
  const parsed = parseDormitoryColumns(dormitoryColumns(dormitory));
  const address = requireString(parsed.address, "住宿信息缺少签到地址");
  const checkInRadius = requireStringOrNumber(parsed.checkInRadius, "住宿信息缺少签到半径");
  const saveUrl = new URL(CHECK_IN_URL);
  saveUrl.searchParams.set("formId", formId);
  saveUrl.searchParams.set("isSubmitProcess", "false");

  try {
    const savePayload = await fetchJson<DataResponse>(saveUrl.toString(), token, {
      method: "POST",
      headers: { "Content-Type": "application/json;charset=UTF-8" },
      body: JSON.stringify({
        id: taskId,
        formId,
        tsrq: formatChinaDate(),
        xh: studentId,
        qdsj: checkInWindow,
        qsqddd: address,
        qdbj: checkInRadius,
        qddz: {
          // 用反推并通过 verify 的坐标，而不是登记坐标。
          latitude: location.latitude,
          longitude: location.longitude,
          address,
          netType: optionalStringOrNumber(parsed.mapProfile.netType, "wifi"),
          operatorType: optionalStringOrNumber(parsed.mapProfile.operatorType, "unknown"),
          imei: optionalStringOrNumber(parsed.mapProfile.imei, "imei"),
          time: Date.now(),
          provider: optionalStringOrNumber(parsed.mapProfile.provider, "lbs"),
          isFromMock: optionalBoolean(parsed.mapProfile.isFromMock, false),
          isGpsEnabled: optionalBoolean(parsed.mapProfile.isGpsEnabled, true),
          isWifiEnabled: optionalBoolean(parsed.mapProfile.isWifiEnabled, true),
          isMobileEnabled: optionalBoolean(parsed.mapProfile.isMobileEnabled, false),
          isOffset: optionalBoolean(parsed.mapProfile.isOffset, true),
          cityAdCode: optionalStringOrNumber(parsed.mapProfile.cityAdCode, "023"),
          districtAdCode: optionalStringOrNumber(parsed.mapProfile.districtAdCode, "500109"),
          isArea: true,
          tip: location.tip || "当前在签到范围内",
        },
      }),
    });
    assertBusinessSuccess(savePayload, "临时签到提交");
  } catch (error) {
    if (!isAlreadyCheckedInError(error) || !(await confirmCheckIn(token))) throw error;
    return { state: "checked_in", message: "今日临时签到已完成" };
  }

  if (await confirmCheckIn(token)) {
    return { state: "checked_in", message: "临时签到已完成" };
  }

  throw new Error("签到请求已提交，但未能确认签到状态，请刷新后重试");
}
