import { describe, expect, it } from 'vitest';

import { versionOf } from '../../testing/card-world.ts';
import { idOf } from '../../testing/frame-actions-world.ts';
import { A, frameOf, setupMove, T1 } from '../../testing/move-world.ts';
import { frameIdsOf } from './workspace-parts.ts';

describe('frameIdsOf', () => {
  it('names every row of a project, a card’s versions right behind its main, so a move read backwards keeps the user’s order', () => {
    // frame 4 is the older card, so the card of frame 1 stands first in the project's own order
    const w = setupMove([frameOf(4, T1), frameOf(1, T1), versionOf(2, 1, 1), versionOf(3, 1, 2)]);

    expect(frameIdsOf(w.repo, A.id, 'active')).toEqual([1, 3, 2, 4].map(idOf));
    expect(frameIdsOf(w.repo, A.id, 'trashed')).toEqual([]);
  });
});
