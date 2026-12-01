/** 출처별 최소 간격 + 429/5xx 재시도. 프로세스 안에서 출처마다 요청을 한 줄로 세운다 */
const lastCall = new Map<string, number>();
const chains = new Map<string, Promise<unknown>>();

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type PoliteOpts = {
  source: string;
  minGapMs: number;
  retries?: number;
  init?: RequestInit;
};

export async function politeFetch(url: string, opts: PoliteOpts): Promise<Response> {
  const prev = chains.get(opts.source) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(() => doFetch(url, opts));
  chains.set(opts.source, next);
  return next;
}

async function doFetch(url: string, { source, minGapMs, retries = 5, init }: PoliteOpts): Promise<Response> {
  let attempt = 0;
  for (;;) {
    const wait = (lastCall.get(source) ?? 0) + minGapMs - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall.set(source, Date.now());
    let res: Response;
    try {
      res = await fetch(url, {
        ...init,
        headers: { "User-Agent": "paper-express/0.1 (local research tool)", ...(init?.headers ?? {}) },
        signal: AbortSignal.timeout(30_000),
      });
    } catch (e) {
      if (attempt++ >= retries) throw e;
      await sleep(backoff(attempt));
      continue;
    }
    if ((res.status === 429 || res.status >= 500) && attempt < retries) {
      attempt++;
      const ra = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(ra) && ra > 0 ? ra * 1000 : backoff(attempt));
      continue;
    }
    return res;
  }
}

function backoff(attempt: number) {
  return Math.min(60_000, 1500 * 2 ** (attempt - 1)) + Math.random() * 500;
}
