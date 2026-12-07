import { EVENT_RETENTION } from '../domain/event-envelope.ts';

import type { Clock } from '../../system/index.ts';
import type { EventBus } from './ports.ts';
import type { StudioEvent } from '@onart/contracts';

/** What `makeStreamEvents` needs. */
export interface StreamEventsDeps {
  bus: EventBus;
  /** Stamps the time of a `stream.reset`, the one event the stream makes itself. */
  clock: Clock;
}

/**
 * One client's event stream, until `signal` aborts or the consumer returns; each event
 * exactly once and in id order:
 * - no `lastEventId`, or one newer than the newest stored (the data dir was reset): a new
 *   client, live events only;
 * - an id the store still covers: the kept events after it, then live ones;
 * - an id older than the store keeps, or further back than `EVENT_RETENTION`: one
 *   `stream.reset` (its id is the newest stored one), then live events.
 */
export type StreamEvents = (
  lastEventId: number | undefined,
  signal?: AbortSignal,
  visible?: EventVisible,
) => AsyncGenerator<StudioEvent, void, undefined>;

/** Whether a client may be sent an event: the stream drops the ones it refuses (an agent never gets an anonymous session's). */
export type EventVisible = (event: StudioEvent) => boolean;

/**
 * What a resuming client gets before the live events: nothing for a new client (no id, or one
 * newer than the newest stored), the kept events after its id, or one `stream.reset` when the
 * store cannot cover the gap. Returns the last id it sent (0 when none).
 */
function* catchUp(
  { bus, clock }: StreamEventsDeps,
  lastEventId: number | undefined,
  visible: EventVisible,
): Generator<StudioEvent, number, undefined> {
  const bounds = bus.bounds();
  if (lastEventId === undefined || bounds === undefined || lastEventId > bounds.newest) {
    return 0;
  }
  if (lastEventId < bounds.oldest - 1 || bounds.newest - lastEventId > EVENT_RETENTION) {
    yield {
      id: bounds.newest,
      type: 'stream.reset',
      at: clock.now().toISOString(),
      data: { requestedAfter: lastEventId, oldestKept: bounds.oldest },
    };
    return bounds.newest;
  }
  let last = lastEventId;
  for (const event of bus.readAfter(lastEventId)) {
    last = event.id;
    if (visible(event)) {
      yield event;
    }
  }
  return last;
}

/**
 * Builds the `events` stream (SSE resume with `Last-Event-ID`). It
 * subscribes before it reads the store, so an event published during the catch-up is buffered
 * rather than lost, and it drops any buffered event the catch-up already covered. The stream
 * ends on abort and always unsubscribes.
 */
export const makeStreamEvents = (deps: StreamEventsDeps): StreamEvents =>
  async function* streamEvents(lastEventId, signal, visible = () => true) {
    const pending: StudioEvent[] = [];
    let wake: (() => void) | undefined;
    const unsubscribe = deps.bus.subscribe((event) => {
      pending.push(event);
      wake?.();
    });
    const onAbort = (): void => wake?.();
    signal?.addEventListener('abort', onAbort);
    try {
      let last = yield* catchUp(deps, lastEventId, visible);
      while (signal?.aborted !== true) {
        const event = pending.shift();
        if (event === undefined) {
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
          wake = undefined;
        } else if (event.id > last) {
          last = event.id;
          if (visible(event)) {
            yield event;
          }
        }
      }
    } finally {
      unsubscribe();
      signal?.removeEventListener('abort', onAbort);
    }
  };
