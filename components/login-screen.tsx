import Image from "next/image";
import { Clock3, LoaderCircle, QrCode, ShieldCheck, Smartphone } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { formatRemainingTime, type ViewStage } from "@/components/app-shell-utils";
import { SiteHeader } from "@/components/site-header";

interface LoginScreenProps {
  stage: ViewStage;
  qrImage?: string;
  expiresAt?: number;
  message?: string;
  onRetry: () => void;
}

export function LoginScreen({ stage, qrImage, expiresAt, message, onRetry }: LoginScreenProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (stage !== "waiting" && stage !== "scanned") return;
    if (!expiresAt) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [expiresAt, stage]);

  const secondsRemaining = expiresAt && (stage === "waiting" || stage === "scanned") ? Math.max(0, Math.floor((expiresAt - now) / 1000)) : 0;

  let content: ReactNode = null;

  if (stage === "loading" || stage === "idle") {
    content = (
      <div className="flex flex-col items-center gap-4">
        <div className="relative isolate grid size-44 place-items-center rounded-xl border bg-muted">
          <QrCode className="size-14 text-primary" aria-hidden="true" />
        </div>
        <Button variant="default" size="lg" onClick={onRetry}>
          扫码登录
        </Button>
      </div>
    );
  } else if (stage === "generating") {
    content = (
      <div className="relative isolate grid size-44 place-items-center rounded-xl border bg-muted">
        <LoaderCircle className="size-14 animate-spin text-primary" aria-hidden="true" />
      </div>
    );
  } else if (stage === "waiting" && qrImage) {
    content = (
      <div className="flex flex-col items-center gap-4">
        <div className="relative isolate rounded-xl border bg-white select-none">
          <Image
            src={qrImage}
            alt="登录二维码"
            width={280}
            height={280}
            priority
            unoptimized
            className="pointer-events-none"
          />
        </div>
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Clock3 className="size-3.5" aria-hidden="true" />
          二维码有效期 {formatRemainingTime(secondsRemaining)}
        </p>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Smartphone className="size-4" aria-hidden="true" />
          打开钉钉扫描二维码登录
        </p>

        </div>
    );
  } else if (stage === "scanned") {
    content = (
      <div className="flex flex-col items-center gap-4">
        <div className="relative isolate grid size-44 place-items-center rounded-xl border bg-muted">
          <ShieldCheck className="size-14 text-primary" aria-hidden="true" />
        </div>
        <p className="text-sm text-muted-foreground">已扫描,请在手机上确认登录</p>
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Clock3 className="size-3.5" aria-hidden="true" />
          {formatRemainingTime(secondsRemaining)}
        </p>
      </div>
    );
  } else if (stage === "expired") {
    content = (
      <div className="flex flex-col items-center gap-4">
        <div className="relative isolate grid size-44 place-items-center rounded-xl border bg-muted">
          <QrCode className="size-14 text-muted-foreground" aria-hidden="true" />
        </div>
        <p className="text-sm text-muted-foreground">二维码已过期</p>
        <Button variant="outline" size="lg" onClick={onRetry}>
          重新生成
        </Button>
      </div>
    );
  } else {
    content = (
      <div className="flex flex-col items-center gap-4">
        <Alert variant="destructive" className="max-w-sm">
          <AlertTitle>登录失败</AlertTitle>
          <AlertDescription>{message || "请稍后重试"}</AlertDescription>
        </Alert>
        <Button variant="outline" size="lg" onClick={onRetry}>
          重新生成二维码
        </Button>
      </div>
    );
  }

  return (
    <main data-screen="login" className="min-h-dvh">
      <div className="flex min-h-dvh flex-col">
        <SiteHeader status="未登录" />
        <section data-reveal className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-3 py-16 text-center sm:px-6">
          {content}
        </section>
      </div>
    </main>
  );
}
