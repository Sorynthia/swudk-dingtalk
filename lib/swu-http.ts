import "server-only";

const RETRYABLE_HTTP_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

export class SwuUnauthorizedError extends Error {
  constructor(message = "校内登录状态已失效") {
    super(message);
    this.name = "SwuUnauthorizedError";
  }
}

export function isSwuUnauthorizedError(error: unknown): error is SwuUnauthorizedError {
  return error instanceof SwuUnauthorizedError;
}

function isRetryableNetworkError(error: unknown) {
  return error instanceof TypeError
    || (error instanceof DOMException && error.name === "TimeoutError");
}

/** 统一处理校内请求的认证头、缓存、超时和 HTTP 状态。 */
export async function fetchSwuResponse(
  url: string,
  token: string,
  init?: RequestInit,
  options: { retry?: boolean } = {},
): Promise<Response> {
  const headers = new Headers(init?.headers);
  headers.set("fighter-auth-token", token);

  for (let attempt = 0; attempt < (options.retry ? 2 : 1); attempt += 1) {
    try {
      const timeoutSignal = AbortSignal.timeout(10_000);
      const signal = init?.signal
        ? AbortSignal.any([init.signal, timeoutSignal])
        : timeoutSignal;
      const response = await fetch(url, {
        ...init,
        cache: "no-store",
        signal,
        headers,
      });

      if (response.status === 401 || response.status === 403) {
        throw new SwuUnauthorizedError(`认证 token 已失效：HTTP ${response.status}`);
      }
      if (!response.ok) {
        if (options.retry && attempt === 0 && RETRYABLE_HTTP_STATUS.has(response.status)) {
          await response.body?.cancel();
          continue;
        }
        throw new Error(`校内服务请求失败（HTTP ${response.status}）`);
      }

      return response;
    } catch (error) {
      if (error instanceof SwuUnauthorizedError) throw error;
      if (
        options.retry && attempt === 0 && !init?.signal?.aborted &&
        isRetryableNetworkError(error)
      ) continue;
      throw error;
    }
  }
  throw new Error("校内服务请求失败");
}

export async function fetchSwuJson<T>(
  url: string,
  token: string,
  init?: RequestInit,
  options: { retry?: boolean } = {},
): Promise<T> {
  const response = await fetchSwuResponse(url, token, init, options);
  try {
    return (await response.json()) as T;
  } catch {
    throw new Error("校内服务返回了无法解析的数据");
  }
}
