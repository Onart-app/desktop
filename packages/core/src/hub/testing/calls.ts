import { AppError } from '@onart/contracts';

import type { HubRepoClient } from '../application/ports.ts';
import type { HubRepoRaw } from '../domain/types.ts';

/** The failure a fake client call raises: an `AppError` with the `details.reason` the real client sets. */
export const hubError = (
  reason: 'offline' | 'rate-limited' | 'http' | 'gated' | 'too-large' | 'format',
  details: Record<string, unknown> = {},
): AppError =>
  new AppError(reason === 'gated' ? 'FORBIDDEN' : 'INTERNAL', `Hub ${reason}`, {
    details: { reason, ...details },
  });

/** A promise that rejects when `signal` aborts, at once when it already has; never settles without a signal. */
const aborted = (signal: AbortSignal | undefined): Promise<never> =>
  signal?.aborted === true
    ? Promise.reject(new Error('aborted'))
    : new Promise<never>((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          reject(new Error('aborted'));
        });
      });

/** One call of a fake client: its kind (for `hold` and `peak`), its line in the log and the signal that aborts it. */
interface FakeCall {
  readonly kind: string;
  readonly label: string;
  readonly signal: AbortSignal | undefined;
}

/** A client call run through the recorder: logged, held, counted, failed or aborted as the test asked. */
type RunCall = <T>(call: FakeCall, answer: () => T) => Promise<T>;

/** What every scripted client reports and lets a test do. */
export interface FakeCalls {
  /** The calls made, in order, as each client labels them (`repo:<id>`, `readme:<id>`, …). */
  readonly calls: string[];
  /** How many calls are in flight at the highest, per kind. */
  readonly peak: Record<string, number>;
  /** Makes every call fail with `error` until `fail(undefined)`. */
  fail(error: Error | undefined): void;
  /** Makes the calls of one kind wait until the returned function is called. */
  hold(kind: string): () => void;
  /** Sets what `rate()` answers. */
  setRate(rate: { remaining?: number; resetAt?: number }): void;
}

/** The bookkeeping of a fake's calls: the log, holds, concurrency, an injected failure, abort and the rate. */
function makeFakeCalls(): FakeCalls & {
  rate: HubRepoClient['rate'];
  run: RunCall;
} {
  const calls: string[] = [];
  const holds = new Map<string, Promise<void>>();
  const flying: Record<string, number> = {};
  const peak: Record<string, number> = {};
  let failure: Error | undefined;
  let rate: { remaining?: number; resetAt?: number } = {};

  const enter = (kind: string): void => {
    flying[kind] = (flying[kind] ?? 0) + 1;
    peak[kind] = Math.max(peak[kind] ?? 0, flying[kind] ?? 0);
  };
  const leave = (kind: string): void => {
    flying[kind] = (flying[kind] ?? 1) - 1;
  };
  const checkpoint = async (kind: string, signal: AbortSignal | undefined): Promise<void> => {
    await Promise.race([aborted(signal), holds.get(kind) ?? Promise.resolve()]);
    if (failure !== undefined) {
      throw failure;
    }
  };

  return {
    calls,
    peak,
    fail: (error) => {
      failure = error;
    },
    setRate: (next) => {
      rate = next;
    },
    rate: () => rate,
    hold: (kind) => {
      let release = (): void => undefined;
      holds.set(
        kind,
        new Promise<void>((resolve) => {
          release = () => {
            holds.delete(kind);
            resolve();
          };
        }),
      );
      return release;
    },
    run: async (call, answer) => {
      calls.push(call.label);
      enter(call.kind);
      try {
        await checkpoint(call.kind, call.signal);
        return answer();
      } finally {
        leave(call.kind);
      }
    },
  };
}

/** What a scripted client knows of the calls every catalog makes. */
export interface FakeRepoContent<R extends HubRepoRaw> {
  /** The repo call per repo id. */
  repos: Record<string, R>;
  /** README text per repo id (missing = no README). */
  readmes: Record<string, string>;
}

/** The value found, or the 404 a missing page answers with. */
export const found = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) {
    throw hubError('http', { status: 404, what });
  }
  return value;
};

/**
 * The calls of a scripted client that every catalog shares (`repo`, `readme`, `rate`), over `content`, with the recorder
 * a catalog's own calls (`run`) go through; a call outside the content fails like a missing page.
 */
export function makeFakeRepoClient<R extends HubRepoRaw>(
  content: FakeRepoContent<R>,
): FakeCalls &
  HubRepoClient<R> & {
    run: RunCall;
  } {
  const runner = makeFakeCalls();
  return {
    ...runner,
    repo: (id, signal) =>
      runner.run({ kind: 'repo', label: `repo:${id}`, signal }, () => found(content.repos[id], id)),
    readme: (id, _revision, signal) =>
      runner.run(
        { kind: 'readme', label: `readme:${id}`, signal },
        () => content.readmes[id] ?? null,
      ),
  };
}
