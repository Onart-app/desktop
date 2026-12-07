import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeId } from '../../testing/fake-gallery.ts';
import { useFrameStore } from './frame-store.ts';

import type { CardId, FrameId } from '@onart/contracts';

const frame = (n: number): FrameId => fakeId('frm', n) as FrameId;
const [a, b, c] = [frame(1), frame(2), frame(3)] as [FrameId, FrameId, FrameId];
const plain = { toggle: false, range: false };

beforeEach(() => {
  setActivePinia(createPinia());
});

describe('the frame store', () => {
  it('selects with clicks over the frames in display order', () => {
    const store = useFrameStore();
    store.setOrder([a, b, c]);
    store.click(a, plain);
    store.click(c, { toggle: false, range: true });
    expect(store.selected).toEqual([a, b, c]);
    expect(store.selectedSet.has(b)).toBe(true);
    store.clear();
    expect(store.selected).toEqual([]);
  });

  it('selects all, and loses frames that leave the gallery', () => {
    const store = useFrameStore();
    store.setOrder([a, b, c]);
    store.selectAll();
    expect(store.selected).toEqual([a, b, c]);
    store.setOrder([a, c]);
    expect(store.selected).toEqual([a, c]);
  });

  it('drops the hovered tile with its frame, so a key never acts on a frame that is gone', () => {
    const store = useFrameStore();
    store.setOrder([a, b, c]);
    store.setHovered(b);
    store.setOrder([a, b]);
    expect(store.targets()).toEqual([b]);
    store.setOrder([a]);
    expect(store.hovered).toBeNull();
    expect(store.targets()).toEqual([]);
  });

  it('acts on the selection, else on the hovered tile, else on nothing', () => {
    const store = useFrameStore();
    store.setOrder([a, b, c]);
    expect(store.targets()).toEqual([]);
    store.setHovered(b);
    expect(store.targets()).toEqual([b]);
    store.select([a, c]);
    expect(store.targets()).toEqual([a, c]);
  });

  it('keeps the selection on a card whose main changed: the new main takes the place', () => {
    const store = useFrameStore();
    const cardA = fakeId('crd', 1) as CardId;
    const cardB = fakeId('crd', 2) as CardId;
    store.setOrder(
      [a, b],
      new Map([
        [a, cardA],
        [b, cardB],
      ]),
    );
    store.select([b]);
    store.setOrder(
      [a, c],
      new Map([
        [a, cardA],
        [c, cardB],
      ]),
    );
    expect(store.order).toEqual([a, c]);
    expect(store.selected).toEqual([c]);
    // a card that is gone is simply lost
    store.setOrder([a], new Map([[a, cardA]]));
    expect(store.selected).toEqual([]);
  });

  it('acts on the tile under the pointer when it is outside a selection of one', () => {
    const store = useFrameStore();
    store.setOrder([a, b, c]);
    store.select([a]);
    expect(store.targets()).toEqual([a]);
    store.setHovered(b);
    expect(store.targets()).toEqual([b]);
    store.setHovered(a);
    expect(store.targets()).toEqual([a]);
    store.select([a, c]);
    store.setHovered(b);
    expect(store.targets()).toEqual([a, c]);
  });

  it('ends the series of put-back selections at a selection of the user’s, and starts fresh in a new app', () => {
    const store = useFrameStore();
    store.setOrder([a, b, c]);
    store.selectPutBack([a, b]);
    expect([...store.putBack]).toEqual([a, b]);
    store.click(c, plain);
    expect(store.putBack.size).toBe(0);

    store.selectPutBack([a]);
    setActivePinia(createPinia());
    expect(useFrameStore().putBack.size).toBe(0);
  });

  it('delivers intents to the listeners that are there, until they stop', () => {
    const store = useFrameStore();
    const seen = vi.fn();
    const stop = store.onIntent(seen);
    store.emit({ kind: 'ref', ids: [a, b] });
    store.emit({ kind: 'prompt', id: c });
    stop();
    store.emit({ kind: 'open', id: a });
    expect(seen.mock.calls.map((call: unknown[]) => call[0])).toEqual([
      { kind: 'ref', ids: [a, b] },
      { kind: 'prompt', id: c },
    ]);
  });
});
