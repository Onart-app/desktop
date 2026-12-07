import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';

import { frameRef } from './draft-logic.ts';
import { FRAME } from './draft-harness.ts';
import { useDraftStore } from './draft-store.ts';
import { actSize } from './matrix.ts';

import type { MaskRef } from '../../entities/frame/index.ts';

beforeEach(() => {
  setActivePinia(createPinia());
});

/** A mask with detail areas and an edit area beside them. */
const EDITED: MaskRef = {
  id: 'ast_000000000d',
  width: 1024,
  height: 1536,
  detail: { areas: 2, strength: 0.4 },
};
/** The same mask with detail areas alone. */
const DETAIL: MaskRef = { ...EDITED, editless: true };

describe('actSize', () => {
  it('counts the combinations of the prompt times the count', () => {
    const draft = useDraftStore();
    draft.assign({ prompt: '{red|blue} hat', count: 3 });
    expect(actSize(draft)).toEqual({ prompts: 2, frames: 6 });
  });

  it('is one frame of each prompt in an edit, whatever the count, and the count stays the draft’s own', () => {
    const draft = useDraftStore();
    draft.assign({ refs: [frameRef(FRAME)], base: true, mask: DETAIL, count: 4 });
    expect(actSize(draft)).toEqual({ prompts: 1, frames: 1 });
    // an edit area beside the detail ones, with a matrix: one edit of each combination
    draft.assign({ mask: EDITED, prompt: '{red|blue} hat' });
    expect(actSize(draft)).toEqual({ prompts: 2, frames: 2 });
    expect(draft.count).toBe(4);
    // the edit ends: the count counts again
    draft.assign({ base: false, mask: null });
    expect(actSize(draft).frames).toBe(8);
  });
});
