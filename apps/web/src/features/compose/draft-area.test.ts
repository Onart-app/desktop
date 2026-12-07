import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';

import { frameRef } from './draft-logic.ts';
import { FRAME, memorySeam, OTHER, placeOf, settle, WS_A, WS_S } from './draft-harness.ts';
import { keepDraft } from './draft-persist.ts';
import { useDraftStore } from './draft-store.ts';

beforeEach(() => {
  setActivePinia(createPinia());
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('keepDraft with a painted area', () => {
  it('brings back the painted area with its base, and never the session’s or one without its base', async () => {
    const mask = { id: 'ast_000000000d', width: 1024, height: 1536 } as const;
    const studio = memorySeam();
    const draft = useDraftStore();
    const stop = keepDraft(studio.seam, () => placeOf(WS_A));
    await settle(0);
    draft.assign({ refs: [frameRef(FRAME)], base: true, mask });
    await settle();
    expect(studio.held.get(WS_A)).toMatchObject({ refs: [FRAME], base: true, mask });
    const stored = { ...studio.held.get(WS_A) };

    // the base leaves: the area is not kept without it
    draft.removeRefs([FRAME]);
    await settle();
    expect(studio.held.get(WS_A)).toMatchObject({ refs: [], base: false, mask: null });

    // a mask of the session is no one to keep, whatever its base is
    draft.assign({ refs: [frameRef(FRAME)], base: true, mask: { ...mask, session: true } });
    await settle();
    expect(studio.held.get(WS_A)).toMatchObject({ mask: null });
    stop();

    setActivePinia(createPinia());
    const again = useDraftStore();
    const stopAgain = keepDraft(memorySeam({ [WS_A]: stored }).seam, () => placeOf(WS_A));
    await settle(0);
    expect(again.mask).toEqual(mask);
    stopAgain();
  });

  it('writes no painted area of the session, and the area stored before it comes back after', async () => {
    const mask = { id: 'ast_000000000d', width: 1024, height: 1536 } as const;
    const studio = memorySeam({ [WS_A]: { refs: [FRAME], base: true, mask } });
    const draft = useDraftStore();
    const place = ref(placeOf(WS_A));
    const stop = keepDraft(studio.seam, () => place.value);
    await settle(0);
    expect(draft.mask).toEqual(mask);

    place.value = placeOf(WS_S, true);
    await settle(0);
    draft.assign({
      refs: [{ ...frameRef(OTHER), session: true }],
      base: true,
      mask: { ...mask, session: true },
    });
    await settle();
    expect(studio.writes).toEqual([]);

    place.value = placeOf(WS_A);
    await settle(0);
    expect(draft.mask).toEqual(mask);
    expect(draft.refs.map((one) => one.id)).toEqual([FRAME]);
    stop();
  });
});
