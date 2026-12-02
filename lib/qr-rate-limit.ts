import "server-only";

const RATE_WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS_PER_KEY = 5;
const MAX_GLOBAL_REQUESTS_PER_WINDOW = 100;
const MAX_CONCURRENT_GENERATIONS = 4;
const MAX_QUEUED_GENERATIONS = 8;
const QUEUE_TIMEOUT_MS = 25_000;

interface RateBucket {
  startedAt: number;
  count: number;
}

interface GenerationWaiter {
  state: "queued" | "active" | "cancelled";
  resolve: (granted: boolean) => void;
  timeout: ReturnType<typeof setTimeout>;
}

declare global {
  var swuQrRateBuckets: Map<string, RateBucket> | undefined;
  var swuQrGenerationCount: number | undefined;
  var swuQrGenerationWaiters: GenerationWaiter[] | undefined;
}

const buckets = globalThis.swuQrRateBuckets ?? new Map<string, RateBucket>();
globalThis.swuQrRateBuckets = buckets;
globalThis.swuQrGenerationCount ??= 0;
const waiters = globalThis.swuQrGenerationWaiters ?? [];
globalThis.swuQrGenerationWaiters = waiters;

function consumeBucket(key: string, limit: number, now: number) {
  const existing = buckets.get(key);
  const bucket = !existing || now - existing.startedAt >= RATE_WINDOW_MS
    ? { startedAt: now, count: 0 }
    : existing;
  bucket.count += 1;
  buckets.set(key, bucket);
  return bucket.count <= limit;
}

function clientKey(sessionId: string | undefined) {
  return sessionId ? `client:${sessionId}` : undefined;
}

function allowRequest(sessionId: string | undefined, now: number) {
  const key = clientKey(sessionId);
  if (key && !consumeBucket(key, MAX_REQUESTS_PER_KEY, now)) return false;
  return consumeBucket("global", MAX_GLOBAL_REQUESTS_PER_WINDOW, now);
}

export interface RateLimitLease {
  release: () => void;
}

export interface QueuedRateLimitLease extends RateLimitLease {
  /** Resolves false if the request could not get a slot before the queue timeout. */
  ready: Promise<boolean>;
}

function grantNextWaiter() {
  while (
    (globalThis.swuQrGenerationCount ?? 0) < MAX_CONCURRENT_GENERATIONS
    && waiters.length > 0
  ) {
    const waiter = waiters.shift();
    if (!waiter || waiter.state !== "queued") continue;
    clearTimeout(waiter.timeout);
    waiter.state = "active";
    globalThis.swuQrGenerationCount = (globalThis.swuQrGenerationCount ?? 0) + 1;
    waiter.resolve(true);
  }
}

function releaseActiveSlot() {
  globalThis.swuQrGenerationCount = Math.max(0, (globalThis.swuQrGenerationCount ?? 1) - 1);
  grantNextWaiter();
}

function createActiveLease(): QueuedRateLimitLease {
  globalThis.swuQrGenerationCount = (globalThis.swuQrGenerationCount ?? 0) + 1;
  let released = false;
  return {
    ready: Promise.resolve(true),
    release() {
      if (released) return;
      released = true;
      releaseActiveSlot();
    },
  };
}

/** Immediate lease retained for callers that should reject rather than queue. */
export function acquireQrGenerationLease(
  request: Request,
  sessionId: string | undefined,
  now = Date.now(),
): RateLimitLease | undefined {
  void request;
  for (const [key, bucket] of buckets) {
    if (now - bucket.startedAt >= RATE_WINDOW_MS) buckets.delete(key);
  }
  if (!allowRequest(sessionId, now)) return undefined;
  if ((globalThis.swuQrGenerationCount ?? 0) >= MAX_CONCURRENT_GENERATIONS) return undefined;
  return createActiveLease();
}

/** Queues a bounded number of simultaneous login attempts behind the upstream limit. */
export function acquireQueuedQrGenerationLease(
  request: Request,
  sessionId: string | undefined,
  now = Date.now(),
): QueuedRateLimitLease | undefined {
  void request;
  for (const [key, bucket] of buckets) {
    if (now - bucket.startedAt >= RATE_WINDOW_MS) buckets.delete(key);
  }
  if (!allowRequest(sessionId, now)) return undefined;
  if ((globalThis.swuQrGenerationCount ?? 0) < MAX_CONCURRENT_GENERATIONS) {
    return createActiveLease();
  }
  if (waiters.filter((waiter) => waiter.state === "queued").length >= MAX_QUEUED_GENERATIONS) {
    return undefined;
  }

  let resolveReady!: (granted: boolean) => void;
  const ready = new Promise<boolean>((resolve) => {
    resolveReady = resolve;
  });
  const waiter: GenerationWaiter = {
    state: "queued",
    resolve: resolveReady,
    timeout: setTimeout(() => {
      if (waiter.state !== "queued") return;
      waiter.state = "cancelled";
      const index = waiters.indexOf(waiter);
      if (index >= 0) waiters.splice(index, 1);
      waiter.resolve(false);
    }, QUEUE_TIMEOUT_MS),
  };
  waiters.push(waiter);

  let released = false;
  return {
    ready,
    release() {
      if (released) return;
      released = true;
      if (waiter.state === "queued") {
        clearTimeout(waiter.timeout);
        waiter.state = "cancelled";
        const index = waiters.indexOf(waiter);
        if (index >= 0) waiters.splice(index, 1);
        waiter.resolve(false);
      } else if (waiter.state === "active") {
        waiter.state = "cancelled";
        releaseActiveSlot();
      }
    },
  };
}

/** @internal 仅用于隔离测试状态。 */
export function resetQrRateLimitForTests() {
  buckets.clear();
  for (const waiter of waiters.splice(0)) {
    clearTimeout(waiter.timeout);
    waiter.state = "cancelled";
    waiter.resolve(false);
  }
  globalThis.swuQrGenerationCount = 0;
}
