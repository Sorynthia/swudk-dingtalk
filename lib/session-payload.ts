import "server-only";

import { renderLoginQr } from "@/lib/dingtalk";
import type { LoginSession } from "@/lib/session-store";
import type { SessionPayload } from "@/lib/types";

// 首页和 API 使用相同的公开字段列表，禁止直接序列化整个会话。
export async function sessionPayload(session?: LoginSession): Promise<SessionPayload> {
  if (!session) return { stage: "unauthenticated" };
  const { stage, message } = session;
  if (stage === "waiting" || stage === "scanned") {
    const qrImage = session.qrImage || await renderLoginQr(session.qrCode);
    return { stage, message, qrImage, expiresAt: session.expiresAt };
  }
  if (stage === "authenticated") {
    return { stage, message, profile: session.profile, location: session.location };
  }
  return { stage, message };
}
