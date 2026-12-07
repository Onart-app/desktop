import { describe, expect, it } from 'vitest';
import { ref } from 'vue';

import { makeFakeStudio } from '../../testing/fake-studio.ts';
import { showSide } from '../lib/index.ts';
import { startEventStream } from './events.ts';
import { until } from '../../testing/until.ts';

const AT = '2026-10-17T10:00:00.000Z';

/** A stream over `studio` that records what it reports. */
const follow = (studio: ReturnType<typeof makeFakeStudio>, retryDelay: (n: number) => number) => {
  const seen = { states: [] as string[], ids: [] as number[], resumed: 0, events: 0 };
  const stop = startEventStream({
    client: studio.client,
    retryDelay,
    onEvent: () => {
      seen.events += 1;
    },
    onResumed: () => {
      seen.resumed += 1;
    },
    onState: (state) => seen.states.push(state),
    onLastEventId: (id) => seen.ids.push(id),
  });
  return { seen, stop };
};

describe('startEventStream', () => {
  it('reports live, delivers events in order and stops on request', async () => {
    const studio = makeFakeStudio();
    const { seen, stop } = follow(studio, () => 1);
    await until(() => {
      expect(seen.states).toEqual(['live']);
    });

    studio.emit({ id: 1, type: 'queue.status', at: AT, data: {} });
    studio.emit({ id: 2, type: 'queue.status', at: AT, data: {} });
    await until(() => {
      expect(seen.ids).toEqual([1, 2]);
    });
    stop();

    await until(() => {
      expect(seen.states).toEqual(['live', 'stopped']);
    });
    expect(seen.resumed).toBe(0);
    expect(studio.eventCalls).toEqual([undefined]);
  });

  it('backs off between attempts and starts over after a success', async () => {
    const studio = makeFakeStudio();
    const delays: number[] = [];
    studio.refuseEvents(true);
    const { seen, stop } = follow(studio, (attempt) => {
      delays.push(attempt);
      return 1;
    });
    await until(() => {
      expect(delays.length).toBeGreaterThanOrEqual(3);
    });
    expect(delays.slice(0, 3)).toEqual([0, 1, 2]);

    studio.refuseEvents(false);
    await until(() => {
      expect(seen.resumed).toBe(1);
    });
    studio.drop();
    await until(() => {
      expect(seen.resumed).toBe(2);
    });
    expect(delays.at(-1)).toBe(0);
    stop();
  });

  it('connects again at once, resuming by id, when a call outside the stream found the backend gone', async () => {
    const studio = makeFakeStudio();
    const found = ref(0);
    const seen = { states: [] as string[], ids: [] as number[] };
    const stop = startEventStream({
      client: studio.client,
      retryDelay: () => 1,
      recheckOn: found,
      onEvent: () => undefined,
      onResumed: () => undefined,
      onState: (state) => seen.states.push(state),
      onLastEventId: (id) => seen.ids.push(id),
    });
    await until(() => {
      expect(seen.states).toEqual(['live']);
    });
    studio.emit({ id: 4, type: 'queue.status', at: AT, data: {} });
    await until(() => {
      expect(seen.ids).toEqual([4]);
    });

    studio.refuseEvents(true);
    found.value += 1;
    await until(() => {
      expect(seen.states).toContain('reconnecting');
    });
    studio.refuseEvents(false);
    await until(() => {
      expect(studio.eventCalls.at(-1)).toBe('4');
    });
    stop();
  });

  it('connects again, resuming by id, when the window changes side, and does not call it a drop', async () => {
    const studio = makeFakeStudio();
    const { seen, stop } = follow(studio, () => 1);
    await until(() => {
      expect(seen.states).toEqual(['live']);
    });
    studio.emit({ id: 7, type: 'queue.status', at: AT, data: {} });
    await until(() => {
      expect(seen.ids).toEqual([7]);
    });

    showSide('session');
    await until(() => {
      expect(studio.eventCalls).toEqual([undefined, '7']);
    });
    studio.emit({ id: 8, type: 'queue.status', at: AT, data: {} });
    await until(() => {
      expect(seen.ids).toEqual([7, 8]);
    });
    expect(seen.resumed).toBe(0);
    expect(seen.states).not.toContain('reconnecting');
    stop();
    showSide('normal');
  });
});
