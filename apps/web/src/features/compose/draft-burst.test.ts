import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { useActStore } from '../../shared/lib/index.ts';
import { qwenInfo, stubInfo } from '../../testing/fake-models.ts';
import { BURST_IDLE_MS, quiet } from './draft-burst.ts';
import { useDraftStore } from './draft-store.ts';
import { profileChoices } from './profiles.ts';

import type { ModelInfo } from '@onart/contracts';

/** The label of the one row a burst of changes of these fields makes. */
const burstRow = (...fields: string[]): string[] => [
  w().web.features.compose.burstRow(fields.join(', ')),
];

beforeEach(() => {
  setActivePinia(createPinia());
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-03T10:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the panel’s burst row', () => {
  it('a programmatic write makes no row, the prompt never does, a user’s change does', () => {
    const draft = useDraftStore();
    const act = useActStore();
    quiet(() => {
      draft.steps = 30;
      draft.count = 4;
    });
    draft.prompt = 'a fox';
    expect(act.rows).toHaveLength(0);
    draft.cfg = 5;
    expect(act.rows.map((row) => row.label)).toEqual(burstRow('CFG'));
  });

  it('changes in a burst are one row, a pause or another act closes it', () => {
    const draft = useDraftStore();
    const act = useActStore();
    draft.steps = 20;
    draft.cfg = 3;
    expect(act.rows.map((row) => row.label)).toEqual(
      burstRow(w().web.features.compose.field.steps, 'CFG'),
    );
    act.record({ mark: 'setting', label: 'other', undo: () => undefined, redo: () => undefined });
    draft.count = 3;
    expect(act.rows).toHaveLength(3);
    vi.advanceTimersByTime(BURST_IDLE_MS);
    draft.count = 4;
    expect(act.rows).toHaveLength(4);
  });

  it('walking back restores only the keys that changed in each burst, and walking forward writes them again', async () => {
    const draft = useDraftStore();
    const act = useActStore();
    draft.steps = 20;
    draft.cfg = 3;
    const before = draft.count;
    // later, an act of the user's own changes the count and a programmatic write moves the seed lock
    vi.advanceTimersByTime(BURST_IDLE_MS);
    draft.count = 5;
    quiet(() => {
      draft.seedFixed = true;
    });
    const newest = act.rows.at(-1)?.id ?? '';
    expect((await act.goTo(null)).kind).toBe('done');
    expect([draft.steps, draft.cfg]).toEqual([0, 1]);
    // the seed lock was no burst's key: it stays
    expect([draft.count, draft.seedFixed]).toEqual([before, true]);
    // the flips are quiet: no row of their own
    expect(act.rows).toHaveLength(2);
    expect((await act.goTo(newest)).kind).toBe('done');
    expect([draft.steps, draft.cfg]).toEqual([20, 3]);
    expect(draft.count).toBe(5);
  });

  it('undoing a model switch brings back the other model’s sampler and scheduler, and a manual change of them is a row', async () => {
    const draft = useDraftStore();
    const act = useActStore();
    const start = (info: ModelInfo): void => {
      const [choice] = profileChoices(info, []);
      if (choice === undefined) {
        throw new Error('no profile');
      }
      draft.selectModel(info, choice);
    };
    quiet(() => {
      start(qwenInfo());
    });
    expect([draft.sampler, draft.scheduler]).toEqual(['euler', 'simple']);
    draft.sampler = 'heun';
    expect(act.rows.map((row) => row.label)).toEqual(
      burstRow(w().web.features.compose.field.sampler),
    );
    vi.advanceTimersByTime(BURST_IDLE_MS);
    start(stubInfo());
    expect([draft.modelId, draft.sampler, draft.scheduler]).toEqual(['stub', null, null]);
    expect((await act.goTo(act.rows[0]?.id ?? '')).kind).toBe('done');
    expect([draft.modelId, draft.sampler, draft.scheduler]).toEqual([
      'qwen-image-2.1',
      'heun',
      'simple',
    ]);
  });
});

describe('the panel’s burst row across workspaces', () => {
  const NOTE = { kept: false, clean: null } as const;

  it('belongs to the panel it was made in: a change in another panel opens a row of its own, and the undo writes only into the panel it came from', async () => {
    const draft = useDraftStore();
    const act = useActStore();
    draft.show('wsp_a', NOTE);
    draft.count = 4;
    draft.show('wsp_b', NOTE);
    draft.count = 3;
    expect(act.rows).toHaveLength(2);

    // the newest row is B's: its undo leaves A's panel as it stands, then A's row undoes in A while B shows
    await act.flipLatest('undo');
    expect(draft.count).toBe(2);
    await act.flipLatest('undo');
    expect(draft.count).toBe(2);
    draft.show('wsp_a', NOTE);
    expect(draft.count).toBe(2);
    await act.flipLatest('redo');
    expect(draft.count).toBe(4);
    draft.show('wsp_b', NOTE);
    expect(draft.count).toBe(2);
  });
});
