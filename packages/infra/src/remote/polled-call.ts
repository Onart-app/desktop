import { providerFailureOf } from './provider-wire.ts';

import type { Keyed } from './provider-wire.ts';
import type { RemoteRun } from './remote-engine.ts';

/** What {@link readPolled} needs: the keyed call, the address of the thing polled, the reading of its body, and how many reads in a row may fail. */
export interface PolledRead<Read> {
  readonly keyed: Keyed;
  readonly path: string;
  readonly run: RemoteRun;
  /** Takes what the answer holds; `undefined` for a body with nothing readable. */
  readonly parse: (body: unknown) => Read | undefined;
  /** How many reads of it in a row may fail before the call is given up. */
  readonly failures: number;
}

/**
 * One read of a thing a wire polls: `undefined` for a read that failed or holds nothing readable (read again), an error once `failures`
 * reads in a row failed or the call was cancelled.
 */
export const readPolled = async <Read>(
  options: PolledRead<Read>,
  failed: number,
): Promise<Read | undefined> => {
  try {
    const answer = await options.keyed('GET', options.path, { signal: options.run.signal });
    return options.parse(answer.body);
  } catch (error) {
    if (options.run.signal.aborted || failed + 1 >= options.failures) {
      throw error;
    }
    return undefined;
  }
};

/** The path and query of `address` on the API's own origin; `fallback` for an address on another one (the key goes nowhere else). */
export const pathOn = (
  address: string | null | undefined,
  base: string,
  fallback: string,
): string => {
  if (address === null || address === undefined || !URL.canParse(address)) {
    return fallback;
  }
  const url = new URL(address);
  return url.origin === new URL(base).origin ? `${url.pathname}${url.search}` : fallback;
};

/** How long the cancel of a call we gave up on may wait: it is asked once and its answer changes nothing. */
const CANCEL_MS = 15_000;

/**
 * Asks a call to stop: one POST to its cancel address. Best effort: the call is over for the studio already, so whatever the answer is
 * changes nothing. Resolves whether the service accepted the cancel.
 */
export const postCancel = async (keyed: Keyed, path: string): Promise<boolean> =>
  keyed('POST', path, { signal: new AbortController().signal, timeoutMs: CANCEL_MS }).then(
    () => true,
    () => false, // best effort: a call that stays running costs what it costs
  );

/** What {@link pollUntilDone} needs: the clock, the pace, the deadline and the two steps of a wire that waits for its picture. */
export interface PollOptions<Read, Done> {
  readonly provider: string;
  /** The clock; a test hands a fake one. */
  readonly now: () => number;
  /** Waits `ms`, ending at once as `CANCELLED` when `signal` aborts. */
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  readonly run: RemoteRun;
  /** The pause between two reads. */
  readonly everyMs: number;
  /** How long the wait may last, from now to the end; its passing is `timeout`. */
  readonly withinMs: number;
  /** One read, told how many reads in a row failed: `undefined` for one that failed or holds nothing readable (read again); it throws once too many failed. */
  readonly read: (failed: number) => Promise<Read | undefined>;
  /** Takes what a read holds: the end of the wait, `undefined` to wait on, or a throw for a call the provider ended otherwise. */
  readonly settle: (read: Read) => Done | undefined;
}

/**
 * Reads the provider every `everyMs` until `settle` ends the wait: a read that fails is read again, and the wait ends at the deadline or
 * the run's cancel (a failure that the engine turns back into the job's cancel).
 * @throws {AppError} `PROVIDER_FAILED`.
 */
export const pollUntilDone = async <Read, Done>(
  options: PollOptions<Read, Done>,
): Promise<Done> => {
  const { provider, run } = options;
  const deadline = options.now() + options.withinMs;
  for (let failed = 0; ;) {
    if (run.signal.aborted) {
      throw providerFailureOf(provider, 'other', 'the call was cancelled while it ran');
    }
    if (options.now() >= deadline) {
      throw providerFailureOf(provider, 'timeout');
    }
    const read = await options.read(failed);
    failed = read === undefined ? failed + 1 : 0;
    const done = read === undefined ? undefined : options.settle(read);
    if (done !== undefined) {
      return done;
    }
    await options.sleep(options.everyMs, run.signal);
  }
};
