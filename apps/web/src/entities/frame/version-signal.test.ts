import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';

import { fakeFrame, fakeId } from '../../testing/fake-gallery.ts';
import { useVersionSignal, VERSION_RUN_GAP_MS } from './version-signal.ts';

beforeEach(() => {
  setActivePinia(createPinia());
});

describe('the version signal', () => {
  it('counts the versions of one card that follow each other as one run, and starts again after a pause', () => {
    const signal = useVersionSignal();
    const base = fakeFrame();
    const version = () => fakeFrame({ cardId: base.id, parentId: base.id });

    signal.note(version(), 0);
    signal.note(version(), VERSION_RUN_GAP_MS);
    expect([signal.card, signal.count]).toEqual([base.id, 2]);

    signal.note(version(), 3 * VERSION_RUN_GAP_MS);
    expect(signal.count).toBe(1);
  });

  it('is silent for the seeds of the request that founded the card', () => {
    const signal = useVersionSignal();
    const founded = fakeFrame({ cardId: fakeId('crd', 5) });
    signal.note(founded, 0, true);
    signal.note(fakeFrame({ cardId: founded.cardId, main: false }), 1, true);
    expect([signal.seq, signal.card]).toEqual([0, null]);
  });
});
