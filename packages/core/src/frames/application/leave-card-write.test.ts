import { describe, expect, it } from 'vitest';

import { A, B, T1, frameOf, setupMove } from '../../testing/move-world.ts';
import { idOf } from '../../testing/frame-actions-world.ts';

/** A card of a main and a version, both in the trash; the version is then restored alone, so it leaves for a card of its own. */
const trashedCard = async () => {
  const w = setupMove([frameOf(1, T1), frameOf(2, T1, { cardId: idOf(1), main: false })]);
  await w.trashFrames({ ids: [idOf(1)] });
  expect(w.repo.rows.map((row) => row.status)).toEqual(['trashed', 'trashed']);
  return w;
};

/** The version as the trash holds it: still a version of the main's card, trashed in project A. */
const expectStillInTrash = (w: Awaited<ReturnType<typeof trashedCard>>): void => {
  expect(w.repo.findById(idOf(2))).toMatchObject({
    status: 'trashed',
    projectId: A.id,
    cardId: idOf(1),
    main: false,
  });
  expect(w.repo.versionsOf(idOf(1)).map((row) => row.id)).toEqual([idOf(1), idOf(2)]);
  expect(w.repo.moves.size).toBe(0);
};

describe('a version that leaves its card on a restore: the card and the row are written in one step', () => {
  it('keeps the card and the trash when the row cannot be written', async () => {
    const w = await trashedCard();
    w.state.frames = {
      ...w.repo,
      relocate: () => {
        throw new Error('the row refused');
      },
    };

    await expect(w.restoreFrames({ ids: [idOf(2)] })).rejects.toThrow('the row refused');

    expectStillInTrash(w);
  });

  it('puts the card back when the twin turn of a restore into another project cannot be made', async () => {
    const w = await trashedCard();
    w.turns.insert = () => {
      throw new Error('the turn refused');
    };

    await expect(w.restoreFrames({ ids: [idOf(2)], projectId: B.id })).rejects.toThrow(
      'the turn refused',
    );

    expectStillInTrash(w);
  });

  it('gives the version a card of its own when the restore goes through', async () => {
    const w = await trashedCard();

    await w.restoreFrames({ ids: [idOf(2)] });

    const restored = w.repo.findById(idOf(2));
    expect(restored).toMatchObject({ status: 'active', projectId: A.id });
    expect(restored?.cardId).not.toBe(idOf(1));
    expect(restored).not.toHaveProperty('main');
  });
});
