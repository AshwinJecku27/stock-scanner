/**
 * Small HTTP utilities: JSON fetch with timeout + retry on 429/5xx,
 * and a concurrency limiter to stay inside provider rate limits.
 */

export class HttpError extends Error {
  constructor(
    public status: number,
    public url: string,
    body: string,
  ) {
    super(`HTTP ${status} for ${redact(url)}: ${body.slice(0, 200)}`);
  }
}

/** Strip API keys from URLs before they reach logs. */
export function redact(url: string): string {
  return url.replace(/(apiKey|apikey|token|key)=[^&]+/gi, "$1=***");
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchJson<T>(
  url: string,
  init: RequestInit & { timeoutMs?: number; retries?: number } = {},
): Promise<T> {
  const { timeoutMs = 15_000, retries = 3, ...rest } = init;
  let attempt = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...rest, signal: ctrl.signal, cache: "no-store" });
      if (res.ok) return (await res.json()) as T;
      const body = await res.text();
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        const retryAfter = Number(res.headers.get("retry-after"));
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt);
        attempt++;
        continue;
      }
      throw new HttpError(res.status, url, body);
    } catch (err) {
      if (err instanceof HttpError) throw err;
      if (attempt < retries) {
        await sleep(500 * 2 ** attempt);
        attempt++;
        continue;
      }
      throw new Error(`Request failed for ${redact(url)}: ${(err as Error).message}`);
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Run async tasks with at most `concurrency` in flight. Preserves input order. */
export async function mapLimit<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

/** Await a promise, returning `fallback` (and recording a warning) on failure. */
export async function safe<T>(p: Promise<T>, fallback: T, warnings?: string[], label?: string): Promise<T> {
  try {
    return await p;
  } catch (err) {
    if (warnings && label) warnings.push(`${label}: ${(err as Error).message}`);
    return fallback;
  }
}

/** Simple per-process rate limiter (min interval between calls). */
export function rateLimiter(minIntervalMs: number) {
  let lastCall = 0;
  let chain = Promise.resolve();
  return function schedule<T>(fn: () => Promise<T>): Promise<T> {
    const run = chain.then(async () => {
      const wait = lastCall + minIntervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      lastCall = Date.now();
    });
    chain = run.catch(() => undefined);
    return run.then(fn);
  };
}
