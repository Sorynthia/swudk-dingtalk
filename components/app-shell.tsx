"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Dashboard } from "@/components/dashboard";
import { LoginScreen } from "@/components/login-screen";
import { MaintenanceScreen } from "@/components/maintenance-screen";
import { readPayload, type ViewStage } from "@/components/app-shell-utils";
import { requestLogout } from "@/lib/client-api";
import type { CheckInStatus, SessionPayload } from "@/lib/types";

export { readPayload } from "@/components/app-shell-utils";

interface EnabledAppShellProps {
  initialPayload: SessionPayload;
  initialCheckInStatus?: CheckInStatus;
  initialCheckInError?: string;
}

interface AppShellProps extends EnabledAppShellProps {
  serviceEnabled: boolean;
}

function EnabledAppShell({
  initialPayload,
  initialCheckInStatus,
  initialCheckInError,
}: EnabledAppShellProps) {
  const [stage, setStage] = useState<ViewStage>(() =>
    initialPayload.stage === "unauthenticated" ? "idle" : initialPayload.stage,
  );
  const [qrImage, setQrImage] = useState(initialPayload.qrImage);
  const [expiresAt, setExpiresAt] = useState(initialPayload.expiresAt);
  const [message, setMessage] = useState(initialPayload.message);
  const [profile, setProfile] = useState(initialPayload.profile);
  const [useInitialCheckInState, setUseInitialCheckInState] = useState(true);
  const qrRequestPending = useRef(false);

  useEffect(() => {
    // 迁移旧版本时清除曾以明文保存的住宿信息。
    try {
      window.localStorage.removeItem("swudk.checkin.location.v1");
    } catch {
      // 隐私模式可能禁止访问存储。
    }
  }, []);

  const applyPayload = useCallback((payload: SessionPayload) => {
    setStage(payload.stage);
    setMessage(payload.message);
    if (payload.stage === "waiting" || payload.stage === "scanned") {
      if (payload.qrImage !== undefined) setQrImage(payload.qrImage);
      if (payload.expiresAt !== undefined) setExpiresAt(payload.expiresAt);
    } else {
      setQrImage(undefined);
      setExpiresAt(undefined);
    }
    setProfile(payload.stage === "authenticated" ? payload.profile : undefined);
  }, []);

  const createQrCode = useCallback(async () => {
    if (qrRequestPending.current) return;
    qrRequestPending.current = true;
    setStage("generating");
    setMessage(undefined);
    setQrImage(undefined);
    setExpiresAt(undefined);
    setUseInitialCheckInState(false);
    try {
      const response = await fetch("/api/auth/qr", { method: "POST" });
      applyPayload(await readPayload(response));
    } catch (error) {
      setStage("error");
      setMessage(error instanceof Error ? error.message : "二维码生成失败");
    } finally {
      qrRequestPending.current = false;
    }
  }, [applyPayload]);

  useEffect(() => {
    if (stage !== "waiting" && stage !== "scanned") return;
    let cancelled = false;
    let timer: number | undefined;
    let polling = false;
    let pollController: AbortController | undefined;
    let resumePending = false;
    let pollFailures = 0;

    const schedulePoll = (delay: number) => {
      if (cancelled || document.hidden || polling || timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        void poll();
      }, delay);
    };

    const poll = async () => {
      polling = true;
      pollController = new AbortController();
      try {
        const response = await fetch("/api/auth/status", {
          cache: "no-store",
          signal: pollController.signal,
        });
        const payload = await readPayload(response);
        pollFailures = 0;
        if (!cancelled) applyPayload(payload);
      } catch (error) {
        if (!cancelled && !(error instanceof DOMException && error.name === "AbortError")) {
          pollFailures = Math.min(pollFailures + 1, 4);
          setMessage("连接暂时中断，正在等待恢复");
        }
      } finally {
        pollController = undefined;
        polling = false;
        const nextDelay = resumePending ? 0 : Math.min(2000 * 2 ** pollFailures, 10_000);
        resumePending = false;
        schedulePoll(nextDelay);
      }
    };

    const pausePolling = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = undefined;
      resumePending = false;
      pollController?.abort();
      setMessage(stage === "scanned" ? "已扫码，返回页面后继续确认" : "查询已暂停，返回页面后自动继续");
    };

    const resumePolling = () => {
      if (document.hidden) return;
      pollFailures = 0;
      if (polling) {
        resumePending = true;
        return;
      }
      schedulePoll(0);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) pausePolling();
      else resumePolling();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", pausePolling);
    window.addEventListener("pageshow", resumePolling);
    window.addEventListener("focus", resumePolling);
    window.addEventListener("online", resumePolling);
    schedulePoll(1200);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", pausePolling);
      window.removeEventListener("pageshow", resumePolling);
      window.removeEventListener("focus", resumePolling);
      window.removeEventListener("online", resumePolling);
      if (timer !== undefined) window.clearTimeout(timer);
      pollController?.abort();
    };
  }, [applyPayload, stage]);

  const clearClientSession = useCallback(() => {
    setProfile(undefined);
    setQrImage(undefined);
    setExpiresAt(undefined);
    setMessage(undefined);
    setUseInitialCheckInState(false);
    setStage("idle");
  }, []);

  const logout = async () => {
    await requestLogout();
    clearClientSession();
  };

  if (stage === "authenticated" && profile) {
    return (
      <Dashboard
        profile={profile}
        initialCheckInStatus={useInitialCheckInState ? initialCheckInStatus : undefined}
        initialCheckInError={useInitialCheckInState ? initialCheckInError : undefined}
        initialLocation={useInitialCheckInState ? initialPayload.location : undefined}
        onLogout={logout}
        onSessionExpired={clearClientSession}
        onProfileChange={setProfile}
      />
    );
  }

  return (
    <LoginScreen
      key={expiresAt ?? stage}
      stage={stage}
      qrImage={qrImage}
      expiresAt={expiresAt}
      message={message}
      onRetry={createQrCode}
    />
  );
}

export default function AppShell({ serviceEnabled, ...props }: AppShellProps) {
  return serviceEnabled ? <EnabledAppShell {...props} /> : <MaintenanceScreen />;
}
