import { describe, expect, it } from 'vitest';

import { FRAME_ACTION_IDS } from './frame-action-id.ts';
import { frameActionWords } from './frame-menu.ts';

describe('the words of the frame actions', () => {
  it('gives every action its menu row: a new id without one fails here', () => {
    const wordless = FRAME_ACTION_IDS.filter((id) => {
      try {
        return frameActionWords(id).label === '';
      } catch {
        return true;
      }
    });
    expect(wordless, 'actions with no menu row: add the row to frame-menu-rows.ts').toEqual([]);
  });
});
