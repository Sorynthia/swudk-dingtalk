import AppShell from "@/components/app-shell";
import { isServiceEnabled } from "@/lib/service-status";
import { readSession } from "@/lib/session-http";
import { sessionPayload } from "@/lib/session-payload";
import { sessionConfigured } from "@/lib/session-store";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const enabled = isServiceEnabled() && sessionConfigured();
  const session = enabled ? await readSession() : undefined;
  return <AppShell serviceEnabled={enabled} initialPayload={await sessionPayload(session)} />;
}
