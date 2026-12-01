export type LoginStage = "waiting" | "scanned" | "authenticated" | "expired" | "error";

export type ApiRecord = Record<string, unknown>;

export interface DormitoryProfile {
  address: string | null;
  checkInRadius: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface StudentProfile {
  studentId: string;
  dormitory: DormitoryProfile | null;
  updatedAt: string;
}

export type CheckInState = "available" | "checked_in" | "not_required" | "on_leave" | "unavailable";

export interface CheckInStatus {
  state: CheckInState;
  message: string;
}

/** 反推得到的签到坐标；只有 isArea 为真才允许提交签到。 */
export interface CheckInLocation {
  latitude: number;
  longitude: number;
  isArea: boolean;
  tip: string;
  probes: number;
  adjusted: boolean;
  radius: string | null;
  updatedAt: string;
}

export interface SessionPayload {
  stage: LoginStage | "unauthenticated";
  message?: string;
  qrImage?: string;
  expiresAt?: number;
  profile?: StudentProfile;
  location?: CheckInLocation;
}
