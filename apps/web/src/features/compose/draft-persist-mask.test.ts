import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { frameRef } from './draft-logic.ts';
import { keepDraft } from './draft-persist.ts';
import { useDraftStore } from './draft-store.ts';
import { FRAME, memorySeam, placeOf, settle, WS_A } from './draft-harness.ts';

beforeEach(() => {
  setActivePinia(createPinia());
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('keepDraft with a painted mask', () => {
  it('brings back the mask with its remove areas after the draft is read again', async () => {
    const studio = memorySeam();
    const stop = keepDraft(studio.seam, () => placeOf(WS_A));
    await settle(0);
    const mask = { id: 'ast_000000000a' as const, width: 64, height: 48, remove: { areas: 2 } };
    useDraftStore().assign({ refs: [frameRef(FRAME)], base: true, mask });
    await settle();
    stop();

    setActivePinia(createPinia());
    const stopAgain = keepDraft(studio.seam, () => placeOf(WS_A));
    await settle(0);
    expect(useDraftStore().mask).toMatchObject(mask);
    stopAgain();
  });

  it('does not keep a mask with detail areas, which the stored draft has no field for', async () => {
    const studio = memorySeam();
    const stop = keepDraft(studio.seam, () => placeOf(WS_A));
    await settle(0);
    const mask = { id: 'ast_000000000a' as const, width: 64, height: 48 };
    useDraftStore().assign({
      refs: [frameRef(FRAME)],
      base: true,
      mask: { ...mask, detail: { areas: 1, strength: 0.4 } },
    });
    await settle();
    expect(studio.held.get(WS_A)).toMatchObject({ mask: null });
    stop();
  });
});
