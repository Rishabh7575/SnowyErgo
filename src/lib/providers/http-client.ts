/**
 * Shared hardened HTTP client for authorized external provider integrations.
 *
 * Guarantees:
 * - Explicit request timeout via AbortController.
 * - Bounded retries with exponential backoff + jitter.
 * - Respects HTTP 429 Retry-After without creating infinite retry loops.
 * - Never retries 401/403 authentication errors.
 * - Never logs request headers, API keys, OAuth tokens, or client secrets.
 */

export class ProviderHttpError extends Error {
  public readonly statusCode: number;
  public readonly code:
    | "PROVIDER_AUTH_ERROR"
    | "PROVIDER_RATE_LIMITED"
    | "PROVIDER_TIMEOUT"
    | "PROVIDER_UPSTREAM_ERROR"
    | "PROVIDER_SCHEMA_ERROR"
    | "PROVIDER_NOT_CONFIGURED";
  public readonly retryable: boolean;
  public readonly retryAfterMs?: number;

  constructor(
    message: string,
    opts: {
      statusCode: number;
      code: ProviderHttpError["code"];
      retryable: boolean;
      retryAfterMs?: number;
    },
  ) {
    super(message);
    this.name = "ProviderHttpError";
    this.statusCode = opts.statusCode;
    this.code = opts.code;
    this.retryable = opts.retryable;
    this.retryAfterMs = opts.retryAfterMs;
  }
}

export interface ProviderFetchOptions {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxRetries?: number;
  baseBackoffMs?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
  randomImpl?: () => number;
}

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_BASE_BACKOFF_MS = 250;
const MAX_RETRY_AFTER_MS = 10_000;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(headerVal: string | null): number | undefined {
  if (!headerVal) return undefined;
  const trimmed = headerVal.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.round(seconds * 1000));
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, dateMs - Date.now()));
  }
  return undefined;
}

function computeBackoffMs(
  attempt: number,
  baseBackoffMs: number,
  randomImpl: () => number,
  retryAfterMs?: number,
): number {
  if (typeof retryAfterMs === "number" && retryAfterMs > 0) {
    return Math.min(MAX_RETRY_AFTER_MS, retryAfterMs);
  }
  const exponential = baseBackoffMs * 2 ** attempt;
  const jitter = Math.floor(randomImpl() * Math.max(50, exponential * 0.35));
  return Math.min(MAX_RETRY_AFTER_MS, exponential + jitter);
}

export async function providerFetchJson(
  url: string,
  options: ProviderFetchOptions = {},
): Promise<unknown> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleepImpl = options.sleepImpl ?? defaultSleep;
  const randomImpl = options.randomImpl ?? Math.random;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = Math.max(0, Math.min(4, options.maxRetries ?? DEFAULT_MAX_RETRIES));
  const baseBackoffMs = options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;

  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchImpl(url, {
        method: options.method ?? "GET",
        headers: options.headers,
        body: options.body,
        signal: controller.signal,
        cache: "no-store",
      });

      clearTimeout(timer);

      if (response.status === 401 || response.status === 403) {
        throw new ProviderHttpError(
          `Provider authentication rejected (HTTP ${response.status}).`,
          {
            statusCode: response.status,
            code: "PROVIDER_AUTH_ERROR",
            retryable: false,
          },
        );
      }

      if (response.status === 429) {
        const retryAfterMs = parseRetryAfterMs(
          response.headers.get("retry-after"),
        );
        const err = new ProviderHttpError(
          "Provider rate limit exceeded (HTTP 429).",
          {
            statusCode: 429,
            code: "PROVIDER_RATE_LIMITED",
            retryable: true,
            retryAfterMs,
          },
        );
        if (attempt < maxRetries) {
          await sleepImpl(
            computeBackoffMs(attempt, baseBackoffMs, randomImpl, retryAfterMs),
          );
          lastError = err;
          continue;
        }
        throw err;
      }

      if (response.status >= 500) {
        const err = new ProviderHttpError(
          `Provider upstream error (HTTP ${response.status}).`,
          {
            statusCode: response.status,
            code: "PROVIDER_UPSTREAM_ERROR",
            retryable: true,
          },
        );
        if (attempt < maxRetries) {
          await sleepImpl(
            computeBackoffMs(attempt, baseBackoffMs, randomImpl),
          );
          lastError = err;
          continue;
        }
        throw err;
      }

      if (!response.ok) {
        throw new ProviderHttpError(
          `Provider request failed (HTTP ${response.status}).`,
          {
            statusCode: response.status,
            code: "PROVIDER_UPSTREAM_ERROR",
            retryable: false,
          },
        );
      }

      return await response.json();
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof ProviderHttpError) {
        if (!err.retryable || attempt >= maxRetries) {
          throw err;
        }
        lastError = err;
        continue;
      }

      const isAbort =
        err instanceof Error &&
        (err.name === "AbortError" || err.name === "TimeoutError");
      const wrapped = new ProviderHttpError(
        isAbort
          ? `Provider request timed out after ${timeoutMs}ms.`
          : "Network error communicating with upstream provider.",
        {
          statusCode: isAbort ? 504 : 502,
          code: isAbort ? "PROVIDER_TIMEOUT" : "PROVIDER_UPSTREAM_ERROR",
          retryable: true,
        },
      );

      if (attempt < maxRetries) {
        await sleepImpl(computeBackoffMs(attempt, baseBackoffMs, randomImpl));
        lastError = wrapped;
        continue;
      }
      throw wrapped;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new ProviderHttpError("Provider request failed after retries.", {
        statusCode: 502,
        code: "PROVIDER_UPSTREAM_ERROR",
        retryable: false,
      });
}

/**
 * Executes async tasks with an explicit concurrency cap to protect upstream
 * provider rate limits during scheduled ingestion sweeps.
 */
export async function mapWithConcurrency<TInput, TOutput>(
  items: readonly TInput[],
  concurrency: number,
  worker: (item: TInput, index: number) => Promise<TOutput>,
): Promise<TOutput[]> {
  const limit = Math.max(1, Math.floor(concurrency));
  const results = new Array<TOutput>(items.length);
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await worker(items[current] as TInput, current);
    }
  }

  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    () => runWorker(),
  );
  await Promise.all(workers);
  return results;
}
