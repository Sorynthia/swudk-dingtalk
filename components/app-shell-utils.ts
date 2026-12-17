import { House, LocateFixed, MapPin, ScanLine } from "lucide-react";

import type { CheckInLocation, CheckInStatus, DormitoryProfile, LoginStage, SessionPayload } from "@/lib/types";

export type ViewStage = LoginStage | "loading" | "idle" | "generating" | "unauthenticated";

export function formatDormitory(dormitory: DormitoryProfile | null) {
  return dormitory?.address || "暂无信息";
}

export interface DormitoryField {
  label: string;
  value: string;
  icon: typeof House;
}

export function getDormitoryFields(
  dormitory: DormitoryProfile | null,
  location?: CheckInLocation,
): DormitoryField[] {
  const fields: DormitoryField[] = [];

  if (dormitory?.checkInRadius) {
    fields.push({ label: "签到半径", value: dormitory.checkInRadius, icon: ScanLine });
  }
  if (dormitory && typeof dormitory.latitude === "number" && typeof dormitory.longitude === "number") {
    fields.push({
      label: "登记坐标",
      value: `${dormitory.latitude.toFixed(6)}, ${dormitory.longitude.toFixed(6)}`,
      icon: MapPin,
    });
  }
  // 签到坐标是反推结果，反推成功后替换掉"待反推"占位。
  fields.push({
    label: "签到坐标",
    value: location
      ? `${location.latitude.toFixed(6)}, ${location.longitude.toFixed(6)}`
      : "待反推",
    icon: LocateFixed,
  });

  if (fields.length === 1 && !dormitory) {
    return [{ label: "住宿信息", value: "暂无信息", icon: House }];
  }
  return fields;
}

export function formatUpdatedTime(value: string | undefined) {
  if (!value) return "未知时间";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "未知时间";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(parsed);
}

export function formatRemainingTime(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  if (minutes === 0) return `${remainingSeconds} 秒`;
  if (remainingSeconds === 0) return `${minutes} 分钟`;
  return `${minutes} 分 ${remainingSeconds} 秒`;
}

const SESSION_STAGES = new Set<SessionPayload["stage"]>([
  "waiting",
  "scanned",
  "authenticated",
  "expired",
  "error",
  "unauthenticated",
]);

/** @internal 仅导出以覆盖接口响应校验测试。 */
export async function readPayload(response: Response): Promise<SessionPayload> {
  let value: unknown;
  try {
    value = await response.json();
  } catch {
    throw new Error("服务返回了无法解析的数据");
  }
  const payload = value && typeof value === "object" ? value as Record<string, unknown> : undefined;
  const message = typeof payload?.message === "string" ? payload.message : undefined;
  if (!payload || !SESSION_STAGES.has(payload.stage as SessionPayload["stage"])) {
    throw new Error(message || "服务返回了无效状态");
  }
  if (!response.ok && payload.stage !== "unauthenticated" && payload.stage !== "error") {
    throw new Error(message || "服务暂时不可用");
  }
  return payload as unknown as SessionPayload;
}

export class SessionExpiredError extends Error {
  constructor(message = "登录状态已失效，请重新登录") {
    super(message);
    this.name = "SessionExpiredError";
  }
}

export interface CheckInStatusPayload {
  status: CheckInStatus;
  location?: CheckInLocation;
}

export async function readCheckInStatus(response: Response): Promise<CheckInStatusPayload> {
  const payload = (await response.json()) as {
    status?: CheckInStatus;
    location?: CheckInLocation;
    message?: string;
  };
  if (response.status === 401) throw new SessionExpiredError(payload.message);
  if (!response.ok || !payload.status) throw new Error(payload.message || "签到状态查询失败");
  return { status: payload.status, location: payload.location };
}
