import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { frameRef } from './draft-logic.ts';
import { keepDraft } from './draft-persist.ts';
import { useDraftStore } from './draft-store.ts';
import { FRAME, memorySeam, placeOf, settle, WS_A } from './draft-harness.ts';

import type { LayoutBox } from '@onart/contracts';

beforeEach(() => {
  setActivePinia(createPinia());
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const BOXES: LayoutBox[] = [
  { x: 0.1, y: 0.1, w: 0.3, h: 0.2, kind: 'text', words: 'Open' },
  { x: 0.5, y: 0.4, w: 0.4, h: 0.4, kind: 'object', words: 'a red door' },
];

describe('keepDraft with layout boxes', () => {
  it('brings back the boxes with their base after the draft is read again', async () => {
    const studio = memorySeam();
    const stop = keepDraft(studio.seam, () => placeOf(WS_A));
    await settle(0);
    useDraftStore().assign({ refs: [frameRef(FRAME)], base: true, boxes: BOXES });
    await settle();
    stop();

    setActivePinia(createPinia());
    const stopAgain = keepDraft(studio.seam, () => placeOf(WS_A));
    await settle(0);
    expect(useDraftStore().boxes).toEqual(BOXES);
    stopAgain();
  });

  it('keeps no boxes once the base is dropped before the save', async () => {
    const studio = memorySeam();
    const stop = keepDraft(studio.seam, () => placeOf(WS_A));
    await settle(0);
    const draft = useDraftStore();
    draft.assign({ refs: [frameRef(FRAME)], base: true, boxes: BOXES });
    await settle();
    draft.removeRefs([FRAME]);
    await settle();
    stop();

    setActivePinia(createPinia());
    const stopAgain = keepDraft(studio.seam, () => placeOf(WS_A));
    await settle(0);
    expect(useDraftStore().boxes).toEqual([]);
    stopAgain();
  });

  it('saves only the boxes with words, and the rest of the panel beside them', async () => {
    const studio = memorySeam();
    const stop = keepDraft(studio.seam, () => placeOf(WS_A));
    await settle(0);
    const drawn: LayoutBox = { x: 0.2, y: 0.2, w: 0.2, h: 0.2, kind: 'text', words: '' };
    const [written] = BOXES;
    useDraftStore().assign({
      refs: [frameRef(FRAME)],
      base: true,
      boxes: [...BOXES.slice(0, 1), drawn],
      prompt: 'a door',
    });
    await settle();
    expect(studio.held.get(WS_A)).toMatchObject({ prompt: 'a door', boxes: [written] });
    stop();
  });

  it('restores a draft saved before the boxes without any', async () => {
    const studio = memorySeam({ [WS_A]: { prompt: 'old', refs: [FRAME], base: true } });
    const stop = keepDraft(studio.seam, () => placeOf(WS_A));
    await settle(0);
    expect(useDraftStore().prompt).toBe('old');
    expect(useDraftStore().boxes).toEqual([]);
    stop();
  });
});
