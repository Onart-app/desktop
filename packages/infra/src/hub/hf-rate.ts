/** The window HF's `RateLimit` header reports for one policy (`"api";r=498;t=250`). */
interface RateWindow {
  readonly remaining: number;
  /** Epoch ms when the window resets, when the header said. */
  readonly resetAt?: number;
}

/** What `rate()` answers: the fewest calls left in any window still open. */
export interface RateInfo {
  remaining?: number;
  resetAt?: number;
}

/** One `name;r=<n>;t=<s>` item of a `RateLimit` header. */
const RATE_ITEM = /"?([A-Za-z][\w-]*)"?((?:\s*;\s*[a-z]+=\d+)+)/g;

/** The `key=number` parameters of an item (`r`, `t`). */
const paramsOf = (text: string): Map<string, number> =>
  new Map([...text.matchAll(/([a-z]+)=(\d+)/g)].map((param) => [param[1] ?? '', Number(param[2])]));

/** `{ seconds }`, or nothing when the item named no reset. */
const resetIn = (seconds: number | undefined): { seconds?: number } =>
  seconds === undefined ? {} : { seconds };

/** The `(name, remaining, seconds to reset)` triples of a `RateLimit` header value. */
function parseRateLimit(value: string): { name: string; remaining: number; seconds?: number }[] {
  return [...value.matchAll(RATE_ITEM)].flatMap((match) => {
    const params = paramsOf(match[2] ?? '');
    const remaining = params.get('r');
    return remaining === undefined
      ? []
      : [{ name: match[1] ?? '', remaining, ...resetIn(params.get('t')) }];
  });
}

/** A header's text, `''` when the answer has none. */
const textOf = (response: Response, name: string): string => response.headers.get(name) ?? '';

/** The `Retry-After` header as epoch ms: seconds or an HTTP date. */
export function retryAfter(response: Response, now: number): number | undefined {
  const text = textOf(response, 'retry-after').trim();
  if (text === '') {
    return undefined;
  }
  if (/^\d+$/.test(text)) {
    return now + Number(text) * 1000;
  }
  const date = Date.parse(text);
  return Number.isNaN(date) ? undefined : date;
}

/** Whether a window still counts: it has no known end, or its end is ahead. */
const isOpen = (window: RateWindow, at: number): boolean =>
  window.resetAt === undefined || window.resetAt > at;

/** A window as `rate()` reports it. */
const summary = (window: RateWindow): RateInfo => ({
  remaining: window.remaining,
  ...(window.resetAt === undefined ? {} : { resetAt: window.resetAt }),
});

/** What the answers' `RateLimit` headers said, and when a refused call may be tried again. */
export interface RateTracker {
  /** Remembers the windows an answer reports. */
  observe(response: Response): void;
  /** When (epoch ms) a 429 says to come back: `Retry-After`, else the latest window reset, else a minute. */
  retryAt(response: Response): number;
  /** The window with the fewest calls left, ignoring windows that have reset. */
  rate(): RateInfo;
}

/** Builds the tracker; `now` is epoch ms. */
export function makeRateTracker(now: () => number): RateTracker {
  const windows = new Map<string, RateWindow>();
  return {
    observe: (response) => {
      const at = now();
      for (const { name, remaining, seconds } of parseRateLimit(textOf(response, 'ratelimit'))) {
        windows.set(name, {
          remaining,
          ...(seconds === undefined ? {} : { resetAt: at + seconds * 1000 }),
        });
      }
    },
    retryAt: (response) => {
      const at = now();
      const header = retryAfter(response, at);
      if (header !== undefined) {
        return header;
      }
      const resets = parseRateLimit(textOf(response, 'ratelimit')).flatMap((item) =>
        item.seconds === undefined ? [] : [at + item.seconds * 1000],
      );
      return resets.length > 0 ? Math.max(...resets) : at + 60_000;
    },
    rate: () => {
      const at = now();
      for (const [name, window] of windows) {
        if (!isOpen(window, at)) {
          windows.delete(name);
        }
      }
      const [lowest] = [...windows.values()].sort((a, b) => a.remaining - b.remaining);
      return lowest === undefined ? {} : summary(lowest);
    },
  };
}

/** The first wait of {@link backoffAt} when the answer names none; each further try doubles it. */
const BACKOFF_BASE_MS = 1000;

/**
 * When (epoch ms) a source that answered 429 may be asked again, for a client that waits and retries itself: the answer's `Retry-After`
 * when it has one, else a pause that doubles with each `attempt` already made (1 s, 2 s, 4 s …).
 */
export function backoffAt(response: Response, now: number, attempt: number): number {
  return retryAfter(response, now) ?? now + BACKOFF_BASE_MS * 2 ** attempt;
}
