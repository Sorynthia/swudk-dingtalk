import { CircleCheckBig, Clock3, LoaderCircle, LocateFixed, LogOut, RefreshCw, Send } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDormitory, formatUpdatedTime, getDormitoryFields, readCheckInStatus, SessionExpiredError } from "@/components/app-shell-utils";
import { SiteHeader } from "@/components/site-header";
import type { CheckInLocation, CheckInStatus, StudentProfile } from "@/lib/types";

export interface DashboardProps {
  profile: StudentProfile;
  initialCheckInStatus?: CheckInStatus;
  initialCheckInError?: string;
  initialLocation?: CheckInLocation;
  onLogout: () => void;
  onSessionExpired: () => void;
  onProfileChange: (profile: StudentProfile) => void;
}

export function Dashboard({
  profile,
  initialCheckInStatus,
  initialCheckInError,
  initialLocation,
  onLogout,
  onSessionExpired,
  onProfileChange,
}: DashboardProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string>();
  const [checkInStatus, setCheckInStatus] = useState(initialCheckInStatus);
  const [statusLoading, setStatusLoading] = useState(!initialCheckInStatus && !initialCheckInError);
  const [submitting, setSubmitting] = useState(false);
  const [checkInError, setCheckInError] = useState(initialCheckInError);
  const [location, setLocation] = useState(initialLocation);
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string>();
  const located = Boolean(location?.isArea);
  const [logoutError, setLogoutError] = useState<string>();
  const [loggingOut, setLoggingOut] = useState(false);
  const dormitory = formatDormitory(profile.dormitory);
  const dormitoryFields = useMemo(
    () => getDormitoryFields(profile.dormitory, location),
    [profile.dormitory, location],
  );
  const updatedAt = useMemo(() => formatUpdatedTime(profile.updatedAt), [profile.updatedAt]);

  const loadCheckInStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const payload = await readCheckInStatus(await fetch("/api/check-in", { cache: "no-store" }));
      setCheckInError(undefined);
      setCheckInStatus(payload.status);
      setLocation(payload.location);
    } catch (error) {
      if (error instanceof SessionExpiredError) {
        onSessionExpired();
        return;
      }
      setCheckInError(error instanceof Error ? error.message : "签到状态查询失败");
    } finally {
      setStatusLoading(false);
    }
  }, [onSessionExpired]);

  useEffect(() => {
    if (initialCheckInStatus || initialCheckInError) return;
    let cancelled = false;
    void fetch("/api/check-in", { cache: "no-store" })
      .then(readCheckInStatus)
      .then((payload) => {
        if (cancelled) return;
        setCheckInStatus(payload.status);
        setLocation(payload.location);
      })
      .catch((error: unknown) => {
        if (!cancelled && error instanceof SessionExpiredError) {
          onSessionExpired();
        } else if (!cancelled) {
          setCheckInError(error instanceof Error ? error.message : "签到状态查询失败");
        }
      })
      .finally(() => {
        if (!cancelled) setStatusLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialCheckInError, initialCheckInStatus, onSessionExpired]);

  const refreshProfile = async () => {
    setRefreshing(true);
    setRefreshError(undefined);
    try {
      const response = await fetch("/api/profile", { method: "POST" });
      const payload = (await response.json()) as { profile?: StudentProfile; location?: CheckInLocation; message?: string };
      if (response.status === 401) throw new SessionExpiredError(payload.message);
      if (!response.ok || !payload.profile) throw new Error(payload.message || "信息刷新失败");
      setLocation(payload.location);
      onProfileChange(payload.profile);
      await loadCheckInStatus();
    } catch (error) {
      if (error instanceof SessionExpiredError) {
        onSessionExpired();
        return;
      }
      setRefreshError(error instanceof Error ? error.message : "信息刷新失败");
    } finally {
      setRefreshing(false);
    }
  };

  const locateTemporaryCheckIn = async () => {
    setLocating(true);
    setLocateError(undefined);
    setCheckInError(undefined);
    try {
      const response = await fetch("/api/check-in/locate", { method: "POST" });
      const payload = (await response.json()) as { location?: CheckInLocation; message?: string };
      if (response.status === 401) throw new SessionExpiredError(payload.message);
      if (!response.ok || !payload.location) {
        throw new Error(payload.message || "反推签到坐标失败");
      }
      setLocation(payload.location);
      if (!payload.location.isArea) {
        setLocateError(`未能反推到签到范围内：${payload.location.tip}`);
      }
    } catch (error) {
      if (error instanceof SessionExpiredError) {
        onSessionExpired();
        return;
      }
      setLocateError(error instanceof Error ? error.message : "反推签到坐标失败");
    } finally {
      setLocating(false);
    }
  };

  const submitTemporaryCheckIn = async () => {
    // 必须反推到落在范围内的坐标才允许提交。
    if (!located) {
      setCheckInError("请先反推签到坐标，确认在签到范围内后再签到");
      return;
    }
    setSubmitting(true);
    setCheckInError(undefined);
    try {
      const response = await fetch("/api/check-in", { method: "POST" });
      const payload = await readCheckInStatus(response);
      setCheckInStatus(payload.status);
      setLocation(payload.location);
    } catch (error) {
      if (error instanceof SessionExpiredError) {
        onSessionExpired();
        return;
      }
      setCheckInError(error instanceof Error ? error.message : "临时签到失败");
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    setLogoutError(undefined);
    try {
      await onLogout();
    } catch (error) {
      setLogoutError(error instanceof Error ? error.message : "退出登录失败");
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div data-screen="dashboard" className="min-h-dvh">
      <SiteHeader
          status="已登录"
          actions={
            <>
            <Button
              variant="outline"
              size="icon"
              onClick={refreshProfile}
              disabled={refreshing || submitting || locating || loggingOut}
              aria-label="刷新校园信息"
              title="刷新校园信息"
            >
              <RefreshCw className={refreshing ? "animate-spin" : ""} />
            </Button>
            <Button variant="outline" size="icon" onClick={handleLogout} disabled={loggingOut} aria-label="退出登录" title="退出登录">
              {loggingOut ? <LoaderCircle className="animate-spin" /> : <LogOut />}
            </Button>
            </>
          }
        />

      <div className="mx-auto w-full max-w-4xl px-3 sm:px-6">
      <main className="w-full px-1 py-8 sm:px-2 sm:py-12">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3 font-normal sm:mb-4">学号 {profile.studentId}</Badge>
            <h1 className="text-3xl font-semibold sm:text-4xl">今日寝室签到</h1>
            <p className="mt-3 text-sm text-muted-foreground">核对住宿信息后，完成今天的临时签到</p>
          </div>
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Clock3 className="size-3.5" aria-hidden="true" />
            更新于 {updatedAt}
          </p>
        </div>

        {refreshError && (
          <Alert variant="destructive" className="mt-6">
            <AlertTitle>刷新失败</AlertTitle>
            <AlertDescription>{refreshError}</AlertDescription>
          </Alert>
        )}

        {logoutError && (
          <Alert variant="destructive" className="mt-6">
            <AlertTitle>退出失败</AlertTitle>
            <AlertDescription>{logoutError}</AlertDescription>
          </Alert>
        )}

        <section className="mt-7 grid gap-5 sm:mt-8 lg:grid-cols-[1.08fr_0.92fr]" aria-label="临时签到和住宿详情">
          <div className="rounded-xl border bg-card p-5 sm:p-8">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-primary">今日状态</p>
                <h2 className="mt-2 text-xl font-semibold">临时签到</h2>
              </div>
              {checkInStatus && !statusLoading && (
                <Badge variant={checkInStatus.state === "checked_in" ? "default" : "secondary"}>
                  {checkInStatus.state === "available"
                    ? "待签到"
                    : checkInStatus.state === "checked_in"
                      ? "已完成"
                      : checkInStatus.state === "unavailable"
                        ? "不可签到"
                        : "无需签到"}
                </Badge>
              )}
            </div>
            <p className="mt-2 max-w-lg text-sm leading-6 text-muted-foreground">
              提交时将使用已登记的住宿信息。
            </p>

            <div className="mt-7 min-h-20" aria-live="polite">
              {statusLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-5 w-32" />
                  <Skeleton className="h-4 w-56" />
                </div>
              ) : checkInStatus ? (
                <div className="flex items-start gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-md bg-secondary text-primary">
                    {checkInStatus.state === "checked_in" ? <CircleCheckBig className="size-5" /> : <Clock3 className="size-5" />}
                  </span>
                  <div>
                    <p className="font-medium">
                      {checkInStatus.state === "available" ? "等待签到" : "当前状态"}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">{checkInStatus.message}</p>
                  </div>
                </div>
              ) : null}
            </div>

            {checkInError && (
              <Alert variant="destructive" className="mt-5">
                <AlertTitle>操作失败</AlertTitle>
                <AlertDescription>{checkInError}</AlertDescription>
              </Alert>
            )}

            <Button
              variant="default"
              size="lg"
              className="mt-6 w-full sm:w-auto"
              onClick={submitTemporaryCheckIn}
              disabled={statusLoading || refreshing || loggingOut || submitting || locating || !located || checkInStatus?.state !== "available"}
            >
              {submitting ? <LoaderCircle className="animate-spin" /> : <Send />}
              {submitting
                ? "正在提交…"
                : checkInStatus?.state === "checked_in"
                  ? "今日已签到"
                  : !located
                    ? "请先反推签到坐标"
                    : "执行临时签到"}
            </Button>
          </div>

          <div className="rounded-xl border bg-card p-5 sm:p-8">
            <p className="text-xs font-medium text-muted-foreground">住宿档案</p>
            <h2 className="mt-2 text-xl font-semibold">{dormitory}</h2>
            <div className="mt-6 divide-y">
              {dormitoryFields.map(({ label, value, icon: Icon }) => (
                <div key={`${label}-${value}`} className="flex items-start gap-3 py-4 first:pt-0 last:pb-0">
                  <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">{label}</p>
                    <p className="mt-1 break-words text-sm font-medium">{value}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-5 border-t pt-5">
              <p className="text-xs leading-5 text-muted-foreground">
                {location
                  ? `${location.tip} · 探测 ${location.probes} 次`
                  : "签到前先反推坐标，确认落在签到范围内"}
              </p>
              <Button
                variant="outline"
                size="sm"
                className="mt-3 w-full sm:w-auto"
                onClick={locateTemporaryCheckIn}
                disabled={locating || submitting || refreshing || statusLoading || loggingOut}
              >
                {locating ? <LoaderCircle className="animate-spin" /> : <LocateFixed />}
                {locating ? "反推中…" : located ? "重新反推" : "反推坐标"}
              </Button>

              {locateError && (
                <Alert variant="destructive" className="mt-3">
                  <AlertTitle>反推失败</AlertTitle>
                  <AlertDescription>{locateError}</AlertDescription>
                </Alert>
              )}
            </div>
          </div>
        </section>

        <Separator className="mt-8 sm:mt-12" />
        <footer className="flex flex-col gap-2 py-6 text-xs leading-5 text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>钉钉扫码打卡 · 非学校官方应用</span>
        </footer>
      </main>
      </div>
    </div>
  );
}
