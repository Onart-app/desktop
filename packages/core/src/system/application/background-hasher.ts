/** What one background hash does with its file; the hasher knows nothing of the catalog that owns the file. */
export interface HashTask {
  /** Computes the sha256; it must reject with an abort when `signal` aborts (the file is then left alone, not marked failed). */
  hash(signal: AbortSignal): Promise<string>;
  /** Takes the finished hash (remember it, save it, tell the listeners). */
  done(sha256: string): Promise<void> | void;
  /** Takes a hash that failed for a reason other than the shutdown (the catalog does not retry it until the file changes). */
  failed(error: unknown): void;
}

/**
 * The one background hasher of the catalogs (LoRAs, LLM models): files hash one at a time, in the order they were asked
 * for, a file already waiting or running is not queued twice, and {@link BackgroundHasher.stop} ends it for shutdown.
 */
export interface BackgroundHasher {
  /** Queues the task under `key`; a no-op when `key` is queued or running, or the hasher is stopped. */
  start(key: string, task: HashTask): void;
  /** The promise that ends the task of `key`, while it is queued or running. */
  running(key: string): Promise<void> | undefined;
  /** Resolves when no hash is queued or running. */
  settled(): Promise<void>;
  /**
   * Ends the hashing for good: a running hash is aborted, the queued ones never start, `start` after this does nothing and
   * nothing is reported afterwards (an aborted file is not failed, so the next start hashes it again). Resolves once the
   * aborted work has unwound.
   */
  stop(): Promise<void>;
}

/** Builds a hasher; one per catalog, stopped with it. */
export const makeBackgroundHasher = (): BackgroundHasher => {
  const halt = new AbortController();
  const pending = new Map<string, Promise<void>>();
  const stopped = (): boolean => halt.signal.aborted;
  let queue: Promise<void> = Promise.resolve();

  const run = async (task: HashTask): Promise<void> => {
    if (stopped()) {
      return;
    }
    try {
      await task.done(await task.hash(halt.signal));
    } catch (error) {
      if (!stopped()) {
        task.failed(error);
      }
    }
  };

  const settled = async (): Promise<void> => {
    while (pending.size > 0) {
      await Promise.all([...pending.values()]);
    }
  };

  return {
    start: (key, task) => {
      if (stopped() || pending.has(key)) {
        return;
      }
      const work = queue.then(() => run(task));
      queue = work;
      pending.set(key, work);
      void work.finally(() => pending.delete(key));
    },
    running: (key) => pending.get(key),
    settled,
    stop: async () => {
      halt.abort();
      await settled();
    },
  };
};

/**
 * Whether a hash cache's key (an absolute path, lower case) is among `gone`: the paths of files deleted for good, lower case with
 * `/` between segments (a catalog forgets what it remembered of them).
 */
export const isForgotten = (gone: ReadonlySet<string>, key: string): boolean =>
  gone.has(key.replaceAll('\\', '/'));
