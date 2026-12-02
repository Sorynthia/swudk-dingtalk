import { cookies } from "next/headers";

import AppShell from "@/components/app-shell";
import { getLoginSession, type LoginSession, SESSION_COOKIE } from "@/lib/session-store";
import type { SessionPayload } from "@/lib/types";
import { isServiceEnabled } from "@/lib/service-status";

export const dynamic = "force-dynamic";

function getInitialPayload(session: LoginSession | undefined): SessionPayload {
  if (!session) return { stage: "unauthenticated" };

  return {
    stage: session.stage,
    message: session.message,
    qrImage: session.stage === "waiting" || session.stage === "scanned" ? session.qrImage : undefined,
    expiresAt: session.stage === "waiting" || session.stage === "scanned" ? session.expiresAt : undefined,
    profile: session.stage === "authenticated" ? session.profile : undefined,
    location: session.stage === "authenticated" ? session.location : undefined,
  };
}

export default async function HomePage() {
  if (!isServiceEnabled()) {
    return <AppShell serviceEnabled={false} initialPayload={{ stage: "unauthenticated" }} />;
  }

  const cookieStore = await cookies();
  const session = getLoginSession(cookieStore.get(SESSION_COOKIE)?.value);
  const initialPayload = getInitialPayload(session);

  return (
    <AppShell
      serviceEnabled
      initialPayload={initialPayload}
    />
  );
}
