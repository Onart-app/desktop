import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { recordAct, useActStore } from '../../shared/lib/index.ts';
import { useDraftStore } from './draft-store.ts';
import { discardUnheld } from './ref-urls.ts';

import type { DraftRef } from './draft-logic.ts';
import type { AssetId } from '@onart/contracts';

const upload = (id: string): DraftRef => ({
  kind: 'asset',
  id: id as AssetId,
  name: id,
  thumb: `blob:${id}`,
});
const X = upload('ast_000000000a');
const Y = upload('ast_000000000b');

let revoked: string[];
beforeEach(() => {
  setActivePinia(createPinia());
  vi.useFakeTimers();
  revoked = [];
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
    revoked.push(url);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('the base an applied draft held', () => {
  it('comes back with the reference when its removal is undone, and goes again on the redo', () => {
    const draft = useDraftStore();
    draft.addRefs([X, Y]);
    draft.assign({ base: true, baseApplied: true });
    draft.removeRefs([X.id]);
    expect(draft.baseApplied).toBe(false);
    draft.restoreRef(X, 0, true, true);
    expect([draft.base, draft.baseApplied]).toEqual([true, true]);
    draft.removeRefs([X.id]);
    expect(draft.baseApplied).toBe(false);
  });

  it('is not made applied by restoring a reference that is not the first', () => {
    const draft = useDraftStore();
    draft.addRefs([X, Y]);
    draft.assign({ base: true, baseApplied: true });
    draft.removeRefs([Y.id]);
    draft.restoreRef(Y, 1, true, true);
    expect(draft.refs.map((one) => one.id)).toEqual([X.id, Y.id]);
    expect(draft.baseApplied).toBe(true);
  });
});

describe('the object URLs of uploaded references', () => {
  it('stay while a reference or a live row of the history holds them, and are revoked after', async () => {
    const draft = useDraftStore();
    draft.addRefs([X]);
    recordAct({ mark: 'setting', label: 'Прибрано', undo: () => undefined, redo: () => undefined });
    draft.removeRefs([X.id]);
    await nextTick();
    expect(revoked).toEqual([]);
    // later the row falls off the journal (its depth): nothing can bring the picture back
    vi.advanceTimersByTime(1000);
    useActStore().setDepth(1);
    recordAct({ mark: 'setting', label: 'Інше', undo: () => undefined, redo: () => undefined });
    await nextTick();
    expect(revoked).toEqual([X.thumb]);
  });

  it('are revoked at once for a picture that never entered the references', () => {
    const draft = useDraftStore();
    const again = { ...X, thumb: 'blob:again' };
    draft.addRefs([X]);
    draft.addRefs([again]);
    discardUnheld([X, again], draft.refs);
    expect(revoked).toEqual(['blob:again']);
  });
});
