import { StudioEventSchema } from '@onart/contracts';

import { CliAbort, failureFromCall } from './failure.ts';
import { withRetries } from './wait.ts';

import type { StudioContext } from './studio-call.ts';
import type { ThreadId } from '@onart/contracts';

/** Why `Watcher.wait` returned: a change by the wanted side, a stream reset, a reopened stream, the time, or an event that does not matter. */
export type Wake = 'pick' | 'reset' | 'reopened' | 'timeout' | 'other';

/** The studio's event stream, narrowed to what `onart wait-picks` wakes on. */
export interface Watcher {
  /** Resolves when something worth a look happened, or `'timeout'` after `ms`. @throws {CliAbort} when the stream cannot be reopened. */
  wait(ms: number): Promise<Wake>;
  /** Closes the stream. */
  close(): void;
}

/** How many times in a row the event stream may fail before `wait-picks` gives up. */
const REOPEN_ATTEMPTS = 5;

/** Why a signal aborted, as an `Error` (a promise rejects with errors only). */
const reasonOf = (signal: AbortSignal | undefined): Error =>
  signal?.reason instanceof Error ? signal.reason : new Error('aborted', { cause: signal?.reason });

/** `setTimeout` as a promise; an abort of `signal` rejects it at once with the signal's reason. */
export const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(reasonOf(signal));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(reasonOf(signal));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });

/** One look at the stream: an event, the end of the stream (with the error that caused it), or the time. */
type LinkStep =
  | { readonly kind: 'event'; readonly value: unknown }
  | { readonly kind: 'ended'; readonly error: unknown }
  | { readonly kind: 'timeout' };

/** The open event stream with its pending read kept between looks. */
interface EventLink {
  next(ms: number): Promise<LinkStep>;
  reopen(): Promise<void>;
  close(): void;
}

/** The retry settings of the stream's opening: the poll gap and the context's cancellation. */
const retryOptions = (ctx: StudioContext, pollMs: number) => ({
  pollMs,
  ...(ctx.signal && { signal: ctx.signal }),
});

/** Opens `events` (with retries). @throws {CliAbort} when the studio does not answer. */
async function openLink(ctx: StudioContext, pollMs: number): Promise<EventLink> {
  const controller = new AbortController();
  const streamSignal =
    ctx.signal === undefined ? controller.signal : AbortSignal.any([controller.signal, ctx.signal]);
  let stream: AsyncIterator<unknown> | undefined;
  let pending: Promise<LinkStep> | undefined;
  const open = async (): Promise<void> => {
    try {
      stream = await ctx.client.events(undefined, { signal: streamSignal });
    } catch (error) {
      throw new CliAbort(failureFromCall(error, ctx.url));
    }
  };
  await withRetries(retryOptions(ctx, pollMs), open);
  return {
    next: async (ms) => {
      if (stream === undefined) {
        return { kind: 'ended', error: new Error('no event stream') };
      }
      // The read stays pending across looks that time out: calling `next()` twice would skip events.
      pending ??= stream.next().then(
        (step): LinkStep =>
          step.done === true
            ? { kind: 'ended', error: new Error('the event stream ended') }
            : { kind: 'event', value: step.value },
        (error: unknown): LinkStep => ({ kind: 'ended', error }),
      );
      let timer: NodeJS.Timeout | undefined;
      let onAbort: (() => void) | undefined;
      const step = await Promise.race([
        pending,
        new Promise<LinkStep>((resolve) => {
          timer = setTimeout(resolve, ms, { kind: 'timeout' });
        }),
        // A caller's abort ends the wait now, not when the timer or the stream next speaks.
        new Promise<never>((_resolve, reject) => {
          const { signal } = ctx;
          if (signal === undefined) return;
          onAbort = () => {
            reject(reasonOf(signal));
          };
          if (signal.aborted) onAbort();
          else signal.addEventListener('abort', onAbort, { once: true });
        }),
      ]).finally(() => {
        clearTimeout(timer);
        if (onAbort !== undefined) ctx.signal?.removeEventListener('abort', onAbort);
      });
      if (ctx.signal?.aborted === true) {
        // The abort also ends the stream, which may have spoken first: the abort wins.
        throw reasonOf(ctx.signal);
      }
      if (step.kind !== 'timeout') {
        pending = undefined;
      }
      return step;
    },
    reopen: async () => {
      pending = undefined;
      stream = undefined;
      await withRetries(retryOptions(ctx, pollMs), open);
    },
    close: () => {
      controller.abort();
    },
  };
}

/** What an event means for `wait-picks`: a change by the wanted side, a reset, or nothing (`other`). */
function wakeOf(event: unknown, by: 'user' | 'any', threadId: ThreadId): Wake {
  const parsed = StudioEventSchema.safeParse(event);
  if (!parsed.success) {
    return 'other';
  }
  const { data } = parsed;
  if (data.type === 'stream.reset') {
    return 'reset';
  }
  return data.type === 'pick.changed' &&
    data.data.threadId === threadId &&
    (by === 'any' || data.data.author === 'user')
    ? 'pick'
    : 'other';
}

/**
 * Opens the event stream (it must be open before the first `picks.list`, so no change slips
 * between the two) and wakes on `pick.changed` of the thread by `by`, on `stream.reset` and on a reopened
 * stream. A stream that ends or fails is reopened after a growing pause, up to five times in a row.
 * @throws {CliAbort} when the stream cannot be opened or reopened (exit 4).
 */
export async function watchPicks(
  ctx: StudioContext,
  by: 'user' | 'any',
  threadId: ThreadId,
  pollMs: number,
): Promise<Watcher> {
  const link = await openLink(ctx, pollMs);
  let failures = 0;
  return {
    wait: async (ms) => {
      const step = await link.next(ms);
      if (step.kind === 'timeout') {
        return 'timeout';
      }
      if (step.kind === 'event') {
        failures = 0;
        return wakeOf(step.value, by, threadId);
      }
      failures += 1;
      if (failures > REOPEN_ATTEMPTS) {
        throw new CliAbort(failureFromCall(step.error, ctx.url));
      }
      await sleep(pollMs * failures, ctx.signal);
      await link.reopen();
      return 'reopened';
    },
    close: () => {
      link.close();
    },
  };
}
