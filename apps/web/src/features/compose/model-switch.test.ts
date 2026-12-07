import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { useActStore } from '../../shared/lib/index.ts';
import { toasts } from '../../shared/ui/index.ts';
import { qwenInfo, withAreaMode } from '../../testing/fake-models.ts';
import { useDraftStore } from './draft-store.ts';
import { switchModel } from './model-switch.ts';
import { profileChoices } from './profiles.ts';

import type { DraftRef } from './draft-logic.ts';
import type { AssetId, FrameId, ModelInfo } from '@onart/contracts';

const ref = (id: string): DraftRef => ({ kind: 'frame', id: id as FrameId, name: id, thumb: '' });
const BASE = ref('frm_base000001');
const ONE = ref('frm_ref0000001');
const MASK = { id: 'ast_mask000001' as AssetId, width: 1024, height: 1024 };

const startOf = (info: ModelInfo) => {
  const [choice] = profileChoices(info, []);
  if (choice === undefined) {
    throw new Error('no profile');
  }
  return choice;
};

/** A model that is text to image only, under another id. */
const textOnly = (): ModelInfo => ({
  ...qwenInfo(),
  id: 'text-only',
  modes: qwenInfo().modes.slice(0, 1),
});

beforeEach(() => {
  setActivePinia(createPinia());
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('switchModel', () => {
  it('takes out the base, its area and a reference in one row, and «Скасувати» brings the model and all three back', async () => {
    const draft = useDraftStore();
    const act = useActStore();
    const qwen = withAreaMode(qwenInfo());
    switchModel(draft, qwen, startOf(qwen));
    draft.addRefs([BASE, ONE]);
    draft.base = true;
    draft.mask = MASK;
    vi.advanceTimersByTime(60_000);
    const rows = act.rows.length;
    const mark = act.rows.at(-1)?.id ?? null;

    switchModel(draft, textOnly(), startOf(textOnly()));
    expect([draft.modelId, draft.refs, draft.base, draft.mask]).toEqual([
      'text-only',
      [],
      false,
      null,
    ]);
    expect(act.rows.length - rows).toBe(1);
    const toast = toasts.at(-1);
    const { chip, refs, removed } = w().web.features.compose;
    expect(toast?.text).toBe(removed([chip.base, w().common.area, refs.lost(1)].join(', ')));

    // the toast's «Скасувати» is its row's undo
    expect((await act.goTo(mark)).kind).toBe('done');
    expect([draft.modelId, draft.refs, draft.base, draft.mask]).toEqual([
      qwen.id,
      [BASE, ONE],
      true,
      MASK,
    ]);
  });

  it('a switch that takes nothing out still makes its row', () => {
    const draft = useDraftStore();
    const act = useActStore();
    const qwen = withAreaMode(qwenInfo());
    switchModel(draft, qwen, startOf(qwen));
    vi.advanceTimersByTime(60_000);
    const rows = act.rows.length;
    switchModel(draft, textOnly(), startOf(textOnly()));
    expect(draft.modelId).toBe('text-only');
    expect(act.rows.length - rows).toBe(1);
  });
});
