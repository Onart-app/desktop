/**
 * Runs `work` over `items` with at most `limit` running at once and returns the results in the items' order. The first
 * rejection rejects the call at once and is the error it carries; the other lanes finish the item they are on and take
 * no more, so a failure does not leave them spending the rate window. Callers catch inside `work` when one failure must
 * not stop the rest.
 */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let failed = false;
  const lane = async (): Promise<void> => {
    while (!failed && next < items.length) {
      const index = next;
      next += 1;
      try {
        results[index] = await work(items[index] as T, index);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return results;
}

/** What a call that left rejects with: its signal's reason when that is an error (an abort is), else an error that says so. */
const abortError = (signal: AbortSignal | undefined): Error =>
  signal?.reason instanceof Error ? signal.reason : new Error('The call was aborted');

/** A run several callers wait for: how many still do, and the signal that tells the run nobody does. */
export interface SharedRun<T> {
  readonly done: Promise<T>;
  waiting: number;
  readonly abandon: AbortController;
}

/**
 * Like {@link once}, for callers that can leave: each caller brings its own `signal`, and its call rejects with the signal's
 * reason when it aborts. The run gets a signal of its own, aborted when the last caller waiting for it has left, so work
 * nobody waits for stops while work another caller still waits for goes on. A caller without a signal never leaves. A call that
 * meets a run already abandoned starts a new one.
 */
export function onceUnlessAbandoned<T>(
  runs: Map<string, SharedRun<T>>,
  key: string,
  signal: AbortSignal | undefined,
  start: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  let run = runs.get(key);
  if (run === undefined || run.abandon.signal.aborted) {
    const abandon = new AbortController();
    const fresh: SharedRun<T> = {
      done: start(abandon.signal).finally(() => {
        if (runs.get(key) === fresh) {
          runs.delete(key);
        }
      }),
      waiting: 0,
      abandon,
    };
    runs.set(key, fresh);
    run = fresh;
  }
  const joined = run;
  joined.waiting += 1;
  return new Promise<T>((resolve, reject) => {
    const leave = (): void => {
      signal?.removeEventListener('abort', leave);
      joined.waiting -= 1;
      if (joined.waiting === 0) {
        joined.abandon.abort();
      }
      reject(abortError(signal));
    };
    // handled before anything can abort the run: a run nobody waits for rejects with the abort, and that is no one's error
    joined.done.then(
      (value) => {
        signal?.removeEventListener('abort', leave);
        resolve(value);
      },
      (error: unknown) => {
        signal?.removeEventListener('abort', leave);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
    if (signal?.aborted === true) {
      leave();
    } else {
      signal?.addEventListener('abort', leave, { once: true });
    }
  });
}

/**
 * Runs `start` unless a run for `key` is in flight in `runs`, in which case that run is shared. The entry goes when the
 * run settles, so a later call starts afresh.
 */
export function once<T>(
  runs: Map<string, Promise<T>>,
  key: string,
  start: () => Promise<T>,
): Promise<T> {
  const running = runs.get(key);
  if (running !== undefined) {
    return running;
  }
  const started = start().finally(() => runs.delete(key));
  runs.set(key, started);
  return started;
}
