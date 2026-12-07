/** Settles like `work`, or rejects as soon as `signal` aborts: a call that ignores its signal cannot hold the lane. */
export const untilAborted = <T>(work: Promise<T>, signal: AbortSignal): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const stop = (): void => {
      reject(new Error('aborted'));
    };
    if (signal.aborted) {
      // The work may already have failed or may fail later (an engine that died under the call aborts it from inside): nobody waits for it.
      work.catch(() => undefined);
      stop();
      return;
    }
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => {
      signal.removeEventListener('abort', stop);
    });
  });
