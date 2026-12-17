import { Sparkles } from "lucide-react";

import { SiteHeader } from "@/components/site-header";

export function MaintenanceScreen() {
  return (
    <main data-service-state="disabled" className="min-h-dvh">
      <div className="flex min-h-dvh flex-col">
        <SiteHeader status="服务关闭" />
        <section data-reveal className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-3 py-16 text-center sm:px-6">
          <div className="relative isolate grid size-44 place-items-center rounded-full border bg-muted">
            <Sparkles className="size-14 text-primary" aria-hidden="true" />
          </div>
          <h1 className="mt-8 text-3xl font-semibold sm:text-4xl">服务暂未开放</h1>
          <p className="mt-4 max-w-md text-sm leading-7 text-muted-foreground sm:text-base">
            当前暂不提供二维码登录、住宿查询与临时签到，请稍后再访问。
          </p>
        </section>
      </div>
    </main>
  );
}
