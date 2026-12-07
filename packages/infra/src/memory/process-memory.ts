import { samplesOf, startPowerShellReader } from './process-reader.ts';

import type { ReaderEvents, ReaderProcess, StartReader } from './process-reader.ts';
import type {
  Clock,
  OwnRoot,
  ProcessMemory,
  ProcessReading,
  ProcessSample,
  Timers,
} from '@onart/core';

// The PC's process table with the studio's roots: the sample the reader (`process-reader.ts`) last answered, kept
// fresh in the background and read without waiting.

/** A sample older than this starts one background refresh (stale while revalidate): a polling window costs one reading in this long. */
export const SAMPLE_MAX_AGE_MS = 5000;
/** The reader leaves after this long with no ask; the last sample stays for the next ask. */
export const IDLE_END_MS = 60_000;
/** How long a reply to `read` may take; a late one ends the reader. */
export const REPLY_LIMIT_MS = 5000;
/** How long the reader may take to compile and say `ready` (a cold PowerShell under load took over 20 s). */
const STARTUP_LIMIT_MS = 30_000;
/** This many refreshes in a row with no good reply stop the reader. */
export const MAX_FAILURES = 3;
/** How long the reader stays stopped after {@link MAX_FAILURES} failures. */
export const PAUSE_MS = 600_000;

/** What the link to the reader reports to the sampler. */
interface LinkReport {
  /** A good reading arrived. */
  readonly samples: (samples: ProcessSample[]) => void;
  /** A refresh ended with no good reading: the reader left, answered late or answered nonsense. */
  readonly failed: () => void;
}

/** The one reader process, one refresh at a time. */
interface ReaderLink {
  /** Whether a refresh is under way. */
  busy(): boolean;
  /** Starts a refresh: the reader is started when there is none, and asked once it listens. */
  refresh(): void;
  /** Ends the reader and drops the refresh under way. */
  letGo(): void;
}

/**
 * Drives the reader: starts it on demand, asks it for a reading, limits the wait ({@link STARTUP_LIMIT_MS} for the first line,
 * {@link REPLY_LIMIT_MS} for a reply) and ends it by its handle when it is late or the sampler lets it go.
 */
const makeReaderLink = (start: StartReader, timers: Timers, report: LinkReport): ReaderLink => {
  let reader: ReaderProcess | undefined;
  /** Bumped when a reader is let go: what an old reader still says is not heard. */
  let generation = 0;
  let ready = false;
  let refreshing = false;
  let cancelLimit: (() => void) | undefined;

  const clearLimit = (): void => {
    cancelLimit?.();
    cancelLimit = undefined;
  };
  const letGo = (): void => {
    generation += 1;
    clearLimit();
    refreshing = false;
    ready = false;
    reader?.end();
    reader = undefined;
  };
  const fail = (): void => {
    letGo();
    report.failed();
  };
  const limit = (ms: number): void => {
    clearLimit();
    cancelLimit = timers.after(ms, fail);
  };
  const ask = (): void => {
    reader?.ask();
    limit(REPLY_LIMIT_MS);
  };
  const listen = (heard: number): ReaderEvents => ({
    ready: () => {
      if (heard !== generation) return;
      ready = true;
      if (refreshing) ask();
    },
    reply: (line) => {
      if (heard !== generation) return;
      clearLimit();
      const samples = samplesOf(line);
      if (samples === undefined) {
        fail();
        return;
      }
      refreshing = false;
      report.samples(samples);
    },
    exit: () => {
      if (heard !== generation) return;
      reader = undefined;
      if (refreshing) fail();
      else letGo();
    },
  });

  return {
    busy: () => refreshing,
    letGo,
    refresh: () => {
      if (refreshing) return;
      refreshing = true;
      if (reader === undefined) {
        try {
          reader = start(listen(generation));
        } catch {
          // the reader could not be spawned: a failed refresh like any other
          fail();
          return;
        }
        limit(STARTUP_LIMIT_MS);
      } else if (ready) {
        ask();
      }
    },
  };
};

/** What the sampler is made of. */
export interface ProcessMemoryOptions {
  /** The roots of the studio's own processes, read before each refresh (record files; never rejects). */
  readonly roots: () => Promise<readonly OwnRoot[]>;
  readonly clock: Clock;
  readonly timers: Timers;
  /** Starts the reader; the real PowerShell one unless a test brings its own. */
  readonly start?: StartReader | undefined;
  /** Where the real reader's compiler writes its files while it compiles, so nothing lands on C:; the system temp folder when absent. */
  readonly tempDir?: string | undefined;
  /** Whether this PC can run the reader; Windows by default. Without it every read is `null`. */
  readonly supported?: boolean | undefined;
  /** Told once when the reader is stopped for failing. */
  readonly warn?: ((message: string) => void) | undefined;
}

/** The process table, and the end of its reader. */
export interface ProcessMemoryReader extends ProcessMemory {
  /** Ends the reader and forgets the sample; later reads are `null` (at shutdown). */
  stop(): void;
}

/**
 * core's `ProcessMemory`: the process table as the reader last answered it, with the roots read before that refresh. `read`
 * never waits and starts nothing but, when the sample is older than {@link SAMPLE_MAX_AGE_MS}, one refresh in the background.
 * The reader starts on the first ask (the first answer is `null`), leaves after {@link IDLE_END_MS} with no ask, and after
 * {@link MAX_FAILURES} refreshes in a row with no good reply stays stopped for {@link PAUSE_MS}.
 */
export const makeProcessMemory = (options: ProcessMemoryOptions): ProcessMemoryReader => {
  const { clock, timers } = options;
  const supported = options.supported ?? process.platform === 'win32';
  let last: { readonly atMs: number; readonly reading: ProcessReading } | undefined;
  let roots: readonly OwnRoot[] = [];
  let loadingRoots = false;
  let failures = 0;
  let pausedUntilMs = 0;
  let stopped = false;
  let cancelIdle: (() => void) | undefined;
  const nowMs = (): number => clock.now().getTime();

  const link = makeReaderLink(options.start ?? startPowerShellReader(options.tempDir), timers, {
    samples: (samples) => {
      const atMs = nowMs();
      last = { atMs, reading: { at: new Date(atMs).toISOString(), samples, roots: [...roots] } };
      failures = 0;
    },
    failed: () => {
      failures += 1;
      if (failures < MAX_FAILURES) return;
      failures = 0;
      last = undefined;
      pausedUntilMs = nowMs() + PAUSE_MS;
      options.warn?.(
        `the process reader failed ${String(MAX_FAILURES)} times in a row; RAM is told from the models alone for ${String(PAUSE_MS / 60_000)} min`,
      );
    },
  });
  const refresh = (): void => {
    if (link.busy() || loadingRoots) return;
    loadingRoots = true;
    void options
      .roots()
      .then(
        (found) => {
          roots = found;
        },
        () => undefined, // the records could not be read: the roots of the last refresh stand
      )
      .then(() => {
        loadingRoots = false;
        if (!stopped) link.refresh();
      });
  };
  const armIdle = (): void => {
    cancelIdle?.();
    // the reader leaves, the last table stays: a window that comes back reads it at once while a new reader starts
    cancelIdle = timers.after(IDLE_END_MS, () => {
      link.letGo();
    });
  };

  return {
    read: () => {
      if (!supported || stopped) return null;
      armIdle();
      const now = nowMs();
      if (now < pausedUntilMs) return null;
      if (last === undefined || now - last.atMs >= SAMPLE_MAX_AGE_MS) refresh();
      return last?.reading ?? null;
    },
    stop: () => {
      stopped = true;
      cancelIdle?.();
      cancelIdle = undefined;
      link.letGo();
      last = undefined;
    },
  };
};
