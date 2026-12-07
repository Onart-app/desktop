import { describe, expect, it } from 'vitest';

import { makeFixedClock, makeMemoryEventBus } from '../../testing/index.ts';
import { EVENT_RETENTION } from '../domain/event-envelope.ts';
import { makeStreamEvents } from './stream-events.ts';

import type { EventDraft } from '../domain/event-envelope.ts';
import type { StudioEvent } from '@onart/contracts';

const engine = (state: 'starting' | 'ready' | 'stopped'): EventDraft => ({
  type: 'engine.status',
  data: { kind: 'comfy', state, model: null },
});

const clock = makeFixedClock('2026-10-16T12:00:00.000Z');

const setup = () => {
  const bus = makeMemoryEventBus(clock);
  return { bus, stream: makeStreamEvents({ bus, clock }) };
};

/** Pulls `count` events from the iterator. */
const take = async (
  iterator: AsyncIterator<StudioEvent>,
  count: number,
): Promise<StudioEvent[]> => {
  const out: StudioEvent[] = [];
  while (out.length < count) {
    const next = await iterator.next();
    if (next.done === true) {
      break;
    }
    out.push(next.value);
  }
  return out;
};

const ids = (events: StudioEvent[]): number[] => events.map((event) => event.id);

describe('makeStreamEvents', () => {
  it('without a last id sends only what is published after it started', async () => {
    const { bus, stream } = setup();
    bus.publish(engine('starting'));
    const iterator = stream(undefined);
    const first = iterator.next();
    bus.publish(engine('ready'));

    expect((await first).value).toMatchObject({ id: 2, type: 'engine.status' });
    await iterator.return();
  });

  it('replays the kept events after the last id, then goes live with no gap or repeat', async () => {
    const { bus, stream } = setup();
    for (const state of ['starting', 'ready', 'stopped'] as const) {
      bus.publish(engine(state));
    }
    const iterator = stream(1);

    const replayed = await take(iterator, 1);
    // Published while the client is between the replay and the live part.
    bus.publish(engine('starting'));
    const rest = await take(iterator, 2);
    const live = iterator.next();
    bus.publish(engine('ready'));

    expect(ids([...replayed, ...rest, (await live).value as StudioEvent])).toEqual([2, 3, 4, 5]);
    await iterator.return();
  });

  it('sends in id order an event that a subscriber published while the bus delivered another', async () => {
    const { bus, stream } = setup();
    bus.subscribe((event) => {
      if (event.type === 'engine.status' && event.data.state === 'stopped') {
        bus.publish(engine('ready')); // answered synchronously, inside the fan-out
      }
    });
    const iterator = stream(undefined);
    const first = take(iterator, 2);
    bus.publish(engine('stopped'));

    expect(ids(await first)).toEqual([1, 2]);
    await iterator.return();
  });

  it('replays from 0 everything kept while nothing was pruned', async () => {
    const { bus, stream } = setup();
    for (const state of ['starting', 'ready'] as const) {
      bus.publish(engine(state));
    }
    const iterator = stream(0);

    expect(ids(await take(iterator, 2))).toEqual([1, 2]);
    await iterator.return();
  });

  it('treats a last id newer than the newest stored (the data dir was reset) as a new client', async () => {
    const { bus, stream } = setup();
    bus.publish(engine('starting'));
    const iterator = stream(500);
    const first = iterator.next();
    bus.publish(engine('ready'));

    expect((await first).value).toMatchObject({ id: 2, type: 'engine.status' });
    await iterator.return();
  });

  it('treats any last id on an empty store as a new client', async () => {
    const { bus, stream } = setup();
    const iterator = stream(7);
    const first = iterator.next();
    bus.publish(engine('ready'));

    expect((await first).value).toMatchObject({ id: 1 });
    await iterator.return();
  });

  it('resumes from the newest stored id with nothing to replay', async () => {
    const { bus, stream } = setup();
    bus.publish(engine('starting'));
    const iterator = stream(1);
    const first = iterator.next();
    bus.publish(engine('ready'));

    expect((await first).value).toMatchObject({ id: 2 });
    await iterator.return();
  });

  it('sends one stream.reset, then live events, for an id the store no longer keeps', async () => {
    const bus = makeMemoryEventBus(clock, 2);
    for (const state of ['starting', 'ready', 'stopped'] as const) {
      bus.publish(engine(state));
    }
    const iterator = makeStreamEvents({ bus, clock })(0);

    const [reset] = await take(iterator, 1);
    const live = iterator.next();
    bus.publish(engine('starting'));

    expect(reset).toEqual({
      id: 3,
      type: 'stream.reset',
      at: '2026-10-16T12:00:00.000Z',
      data: { requestedAfter: 0, oldestKept: 2 },
    });
    expect((await live).value).toMatchObject({ id: 4, type: 'engine.status' });
    await iterator.return();
  });

  it('resets past the 10 000-event replay window, and replays right at its edge', async () => {
    const { bus, stream } = setup();
    for (let n = 0; n <= EVENT_RETENTION; n += 1) {
      bus.publish(engine('ready'));
    }
    // 10 001 published, the newest 10 000 kept: ids 2..10001.
    const edge = stream(1);
    const replayed = await take(edge, EVENT_RETENTION);
    await edge.return();
    const beyond = stream(0);
    const [reset] = await take(beyond, 1);
    await beyond.return();

    expect(replayed).toHaveLength(EVENT_RETENTION);
    expect(replayed[0]?.id).toBe(2);
    expect(replayed.some((event) => event.type === 'stream.reset')).toBe(false);
    expect(reset).toMatchObject({
      id: EVENT_RETENTION + 1,
      type: 'stream.reset',
      data: { requestedAfter: 0, oldestKept: 2 },
    });
  });

  it('drops a live event published during the reset that the reset already covers', async () => {
    const bus = makeMemoryEventBus(clock, 1);
    bus.publish(engine('starting'));
    bus.publish(engine('ready'));
    const iterator = makeStreamEvents({ bus, clock })(0);

    const [reset] = await take(iterator, 1);
    const live = iterator.next();
    bus.publish(engine('stopped'));

    expect(reset).toMatchObject({ type: 'stream.reset', id: 2 });
    expect((await live).value).toMatchObject({ id: 3 });
    await iterator.return();
  });

  it('unsubscribes from the bus when the stream ends, on abort or on return', async () => {
    const { bus, stream } = setup();
    const controller = new AbortController();
    const aborted = stream(undefined, controller.signal);
    const abortedNext = aborted.next();
    const returned = stream(undefined);
    const returnedNext = returned.next();
    expect(bus.subscriberCount()).toBe(2);

    controller.abort();
    await abortedNext;
    expect(bus.subscriberCount()).toBe(1);
    bus.publish(engine('ready'));
    await returnedNext;
    await returned.return();
    expect(bus.subscriberCount()).toBe(0);
  });

  it('ends when the signal aborts and unsubscribes', async () => {
    const { bus, stream } = setup();
    const controller = new AbortController();
    const iterator = stream(undefined, controller.signal);
    const next = iterator.next();
    controller.abort();

    expect(await next).toEqual({ done: true, value: undefined });
    bus.publish(engine('ready'));
    expect(await iterator.next()).toEqual({ done: true, value: undefined });
  });

  it('keeps delivering to the others when one subscriber throws', () => {
    const { bus } = setup();
    const seen: number[] = [];
    bus.subscribe(() => {
      throw new Error('broken listener');
    });
    const unsubscribe = bus.subscribe((event) => seen.push(event.id));
    bus.publish(engine('ready'));
    unsubscribe();
    bus.publish(engine('stopped'));

    expect(seen).toEqual([1]);
  });

  it('drops the events a client may not see, replayed and live alike, and still numbers the rest', async () => {
    const { bus, stream } = setup();
    bus.publish({ ...engine('starting'), workspaceId: 'wsp_aaaaaaaaaa' });
    bus.publish(engine('ready'));
    const iterator = stream(0, undefined, (event) => event.workspaceId === undefined);

    const replayed = await take(iterator, 1);
    const live = iterator.next();
    bus.publish({ ...engine('stopped'), workspaceId: 'wsp_aaaaaaaaaa' });
    bus.publish(engine('starting'));

    expect(ids([...replayed, (await live).value as StudioEvent])).toEqual([2, 4]);
    await iterator.return();
  });
});
