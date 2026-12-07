import { isMainFrame, MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { cardOf, lockMoves, setupCard, stateOf } from '../../testing/card-world.ts';
import { idOf } from '../../testing/frame-actions-world.ts';
import { frameOf, T1 } from '../../testing/move-world.ts';

/** The trash, the restore and the purge of a card's rows: one test per row of the spec's table, over the fakes. */

const TRASH = 'E:\\gallery\\_trash';

describe('frames.trash on a card', () => {
  it('takes the whole card with its main, versions first, each row marked as trashed with its card', async () => {
    const w = setupCard();
    w.repo.setMain(idOf(3));

    const { items } = await w.trashFrames({ ids: [idOf(3)] });

    expect(items.map((item) => item.id)).toEqual([idOf(3)]);
    expect(stateOf(w, 1, 2, 3)).toEqual(['trashed/version', 'trashed/version', 'trashed/main']);
    for (const n of [1, 2, 3]) {
      expect(w.repo.findById(idOf(n))?.trashedFrom).toMatchObject({ card: true });
      expect(w.memory.disk.has(`${TRASH}\\pic${String(n)}.png`)).toBe(true);
    }
    expect(w.journal.entries.map((entry) => entry.frameId)).toEqual([idOf(1), idOf(2), idOf(3)]);
    expect(w.bus.events.at(-1)?.data).toEqual({ ids: [idOf(1), idOf(2), idOf(3)] });
  });

  it('with versionOnly takes the main alone and hands the card, with its marks, to the main’s base when it is alive', async () => {
    const w = setupCard();
    w.repo.setMain(idOf(3));
    await w.voteFrames({ ids: [idOf(3)], vote: 'like' });

    await w.trashFrames({ ids: [idOf(3)], versionOnly: true });

    expect(stateOf(w, 1, 2, 3)).toEqual(['active/version', 'active/main', 'trashed/version']);
    expect(w.repo.findById(idOf(2))?.vote).toBe('like');
    expect(w.repo.findById(idOf(3))?.vote).toBeUndefined();
    expect(w.repo.findById(idOf(3))?.trashedFrom).not.toHaveProperty('card');
    expect(w.bus.events.find((event) => event.type === 'frame.mainChanged')?.data).toMatchObject({
      main: { id: idOf(2) },
      previousId: idOf(3),
    });
  });

  it('with versionOnly hands the card to the newest alive version when the base is gone', async () => {
    const w = setupCard();
    w.repo.setMain(idOf(3));
    await w.trashFrames({ ids: [idOf(2)] });

    await w.trashFrames({ ids: [idOf(3)], versionOnly: true });

    expect(stateOf(w, 1, 2, 3)).toEqual(['active/main', 'trashed/version', 'trashed/version']);
  });

  it('with versionOnly takes the last alive version as the card', async () => {
    const w = setupCard();
    await w.trashFrames({ ids: [idOf(2), idOf(3)] });

    await w.trashFrames({ ids: [idOf(1)], versionOnly: true });

    expect(stateOf(w, 1, 2, 3)).toEqual(['trashed/main', 'trashed/version', 'trashed/version']);
    expect(w.repo.findById(idOf(1))?.trashedFrom).toMatchObject({ card: true });
    expect(w.repo.findById(idOf(2))?.trashedFrom).not.toHaveProperty('card');
  });

  it('takes a version alone, the main and the other versions staying', async () => {
    const w = setupCard();

    await w.trashFrames({ ids: [idOf(2)] });

    expect(stateOf(w, 1, 2, 3)).toEqual(['active/main', 'trashed/version', 'active/version']);
    expect(w.repo.findById(idOf(2))?.trashedFrom).not.toHaveProperty('card');
  });

  it('is refused whole when a job reads one version of the card: nothing moves', async () => {
    const w = setupCard({ inUse: [idOf(3)] });

    await expect(w.trashFrames({ ids: [idOf(1)] })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'in-use', ids: [idOf(3)] },
    });

    expect(stateOf(w, 1, 2, 3)).toEqual(['active/main', 'active/version', 'active/version']);
  });

  it('leaves a card with its main when a file cannot move, and the retry finishes the card', async () => {
    const w = setupCard();
    const undo = lockMoves(w, 'pic1.png');

    await expect(w.trashFrames({ ids: [idOf(1)] })).rejects.toThrow('the disk refused');

    expect(stateOf(w, 1, 2, 3)).toEqual(['active/main', 'trashed/version', 'trashed/version']);
    undo();
    await w.trashFrames({ ids: [idOf(1)] });
    expect(stateOf(w, 1, 2, 3)).toEqual(['trashed/main', 'trashed/version', 'trashed/version']);
  });

  it('hands the card back to the main that could not go alone', async () => {
    const w = setupCard();
    w.repo.setMain(idOf(3));
    await w.voteFrames({ ids: [idOf(3)], vote: 'like' });
    lockMoves(w, 'pic3.png');

    await expect(w.trashFrames({ ids: [idOf(3)], versionOnly: true })).rejects.toThrow(
      'the disk refused',
    );

    expect(stateOf(w, 1, 2, 3)).toEqual(['active/version', 'active/version', 'active/main']);
    expect(w.repo.findById(idOf(3))?.vote).toBe('like');
    expect(w.repo.findById(idOf(2))?.vote).toBeUndefined();
  });
});

describe('frames.trash writes when the frames entered the trash', () => {
  const at = (w: ReturnType<typeof setupCard>, n: number): number | undefined =>
    w.repo.findById(idOf(n))?.trashedAt;

  it('gives every row of a card’s trash the one time the act began', async () => {
    const w = setupCard();
    w.clock.set('2026-11-03T10:00:00.000Z');
    await w.trashFrames({ ids: [idOf(1)] });
    const first = Date.parse('2026-11-03T10:00:00.000Z');
    expect([1, 2, 3].map((n) => at(w, n))).toEqual([first, first, first]);
  });

  it('writes the time of a version trashed alone and of several frames trashed in one call', async () => {
    const w = setupCard({}, [frameOf(4, T1), frameOf(5, T1)]);
    w.clock.set('2026-11-03T10:00:00.000Z');
    await w.trashFrames({ ids: [idOf(2)] });
    w.clock.set('2026-11-03T11:00:00.000Z');
    await w.trashFrames({ ids: [idOf(4), idOf(5)] });

    expect(at(w, 2)).toBe(Date.parse('2026-11-03T10:00:00.000Z'));
    expect(at(w, 4)).toBe(Date.parse('2026-11-03T11:00:00.000Z'));
    expect(at(w, 5)).toBe(at(w, 4));
    expect(at(w, 1)).toBeUndefined();
  });

  it('clears the time on a restore, and a second trash takes a new one', async () => {
    const w = setupCard({}, [frameOf(4, T1)]);
    w.clock.set('2026-11-03T10:00:00.000Z');
    await w.trashFrames({ ids: [idOf(4)] });
    await w.restoreFrames({ ids: [idOf(4)] });
    expect(w.repo.findById(idOf(4))).not.toHaveProperty('trashedAt');

    w.clock.set('2026-11-03T12:00:00.000Z');
    await w.trashFrames({ ids: [idOf(4)] });
    expect(at(w, 4)).toBe(Date.parse('2026-11-03T12:00:00.000Z'));
  });

  it('clears the time of the rows a card’s restore brings back and keeps the one of a version trashed alone', async () => {
    const w = setupCard();
    w.clock.set('2026-11-03T10:00:00.000Z');
    await w.trashFrames({ ids: [idOf(2)] });
    w.clock.set('2026-11-03T11:00:00.000Z');
    await w.trashFrames({ ids: [idOf(1)] });

    await w.restoreFrames({ ids: [idOf(1)] });

    expect(stateOf(w, 1, 2, 3)).toEqual(['active/main', 'trashed/version', 'active/version']);
    expect([1, 3].map((n) => at(w, n))).toEqual([undefined, undefined]);
    expect(at(w, 2)).toBe(Date.parse('2026-11-03T10:00:00.000Z'));
  });
});

describe('frames.restore on a card', () => {
  /** The card trashed whole after version 2 was trashed alone. */
  const trashed = async () => {
    const w = setupCard();
    await w.trashFrames({ ids: [idOf(2)] });
    await w.trashFrames({ ids: [idOf(1)] });
    return w;
  };

  it('brings back the rows trashed with the main, the main first, and leaves a version trashed alone where it is', async () => {
    const w = await trashed();
    w.journal.entries.length = 0;

    const { items } = await w.restoreFrames({ ids: [idOf(1)] });

    expect(items.map((item) => item.id)).toEqual([idOf(1)]);
    expect(stateOf(w, 1, 2, 3)).toEqual(['active/main', 'trashed/version', 'active/version']);
    expect(w.journal.entries.map((entry) => [entry.action, entry.frameId])).toEqual([
      ['restore', idOf(1)],
      ['restore', idOf(3)],
    ]);
    expect(w.memory.disk.has('E:\\alpha\\pic3.png')).toBe(true);
  });

  it('brings a version back into its card when the card has an active main', async () => {
    const w = setupCard();
    await w.trashFrames({ ids: [idOf(2)] });

    await w.restoreFrames({ ids: [idOf(2)] });

    expect(stateOf(w, 1, 2, 3)).toEqual(['active/main', 'active/version', 'active/version']);
    expect(cardOf(w, 2)).toBe(idOf(1));
  });

  it('lets a version leave its card for a card of its own when the card is in the trash', async () => {
    const w = await trashed();

    await w.restoreFrames({ ids: [idOf(2)] });

    const left = w.repo.findById(idOf(2));
    expect(left?.status).toBe('active');
    expect(left !== undefined && isMainFrame(left)).toBe(true);
    expect(left?.cardId).toMatch(/^crd_/);
    expect(stateOf(w, 1, 3)).toEqual(['trashed/main', 'trashed/version']);
    expect(w.repo.versionsOf(idOf(1)).map((row) => row.id)).toEqual([idOf(1), idOf(3)]);
  });

  it('keeps a version in its card when its files cannot come back, and the retry makes it a card of its own', async () => {
    const w = await trashed();
    const undo = lockMoves(w, 'alpha\\pic2.png');

    await expect(w.restoreFrames({ ids: [idOf(2)] })).rejects.toThrow('the disk refused');

    expect(stateOf(w, 2)).toEqual(['trashed/version']);
    expect(cardOf(w, 2)).toBe(idOf(1));
    undo();
    await w.restoreFrames({ ids: [idOf(2)] });
    expect(stateOf(w, 2)).toEqual(['active/main']);
    expect(cardOf(w, 2)).not.toBe(idOf(1));
  });

  it('leaves the main active when a version cannot come back, and a retry through the main finishes the card', async () => {
    const w = await trashed();
    const undo = lockMoves(w, 'alpha\\pic3.png');

    await expect(w.restoreFrames({ ids: [idOf(1)] })).rejects.toThrow('the disk refused');

    expect(stateOf(w, 1, 2, 3)).toEqual(['active/main', 'trashed/version', 'trashed/version']);
    undo();
    await w.restoreFrames({ ids: [idOf(1)] });
    expect(stateOf(w, 1, 2, 3)).toEqual(['active/main', 'trashed/version', 'active/version']);
  });
});

describe('frames.purge on a card', () => {
  const trashedCard = async () => {
    const w = setupCard();
    await w.trashFrames({ ids: [idOf(2)] });
    await w.trashFrames({ ids: [idOf(1)] });
    return w;
  };

  it('takes the rows trashed with the main, the main last, and leaves a version trashed alone', async () => {
    const w = await trashedCard();
    const removed: string[] = [];
    const real = w.memory.remove.bind(w.memory);
    w.state.files = {
      ...w.memory,
      remove: (path) => {
        removed.push(path);
        return real(path);
      },
    };

    // the answer names the frames that lost their files, the version trashed with the main among them
    await expect(w.purgeFrames({ ids: [idOf(1)] })).resolves.toEqual({
      purged: 2,
      ids: [idOf(3), idOf(1)],
    });

    expect(stateOf(w, 1, 2, 3)).toEqual(['purged/main', 'trashed/version', 'purged/version']);
    expect(removed.filter((path) => path.endsWith('.png'))).toEqual([
      `${TRASH}\\pic3.png`,
      `${TRASH}\\pic1.png`,
    ]);
    expect(w.memory.disk.has(`${TRASH}\\pic2.png`)).toBe(true);
  });

  it('takes a version alone, and its row stays as the history’s stub', async () => {
    const w = await trashedCard();

    await expect(w.purgeFrames({ ids: [idOf(2)] })).resolves.toMatchObject({ purged: 1 });

    expect(stateOf(w, 1, 2, 3)).toEqual(['trashed/main', 'purged/version', 'trashed/version']);
    expect(w.repo.versionsOf(idOf(1))).toHaveLength(3);
  });

  it('with {all} takes every row of the trash, versions included', async () => {
    const w = await trashedCard();

    await expect(
      w.purgeFrames({ all: true, workspaceId: MAIN_WORKSPACE_ID }),
    ).resolves.toMatchObject({
      purged: 3,
    });

    expect(stateOf(w, 1, 2, 3)).toEqual(['purged/main', 'purged/version', 'purged/version']);
  });

  it('leaves the main trashed when its files cannot go, and the retry finishes the card', async () => {
    const w = await trashedCard();
    const real = w.memory.remove.bind(w.memory);
    w.state.files = {
      ...w.memory,
      remove: (path) =>
        path.endsWith('pic1.png') ? Promise.reject(new Error('locked')) : real(path),
    };

    await expect(w.purgeFrames({ ids: [idOf(1)] })).rejects.toThrow('locked');

    expect(stateOf(w, 1, 2, 3)).toEqual(['trashed/main', 'trashed/version', 'purged/version']);
    w.state.files = w.memory;
    await expect(w.purgeFrames({ ids: [idOf(1)] })).resolves.toMatchObject({ purged: 1 });
    expect(stateOf(w, 1)).toEqual(['purged/main']);
  });

  it('keeps the main of a card whose version cannot go, and goes on with the other cards of the call', async () => {
    const w = setupCard({}, [frameOf(4, T1)]);
    await w.trashFrames({ ids: [idOf(2)] });
    await w.trashFrames({ ids: [idOf(1), idOf(4)] });
    const real = w.memory.remove.bind(w.memory);
    w.state.files = {
      ...w.memory,
      remove: (path) =>
        path.endsWith('pic3.png') ? Promise.reject(new Error('locked')) : real(path),
    };

    await expect(w.purgeFrames({ ids: [idOf(1), idOf(4)] })).rejects.toThrow('locked');

    expect(stateOf(w, 1, 2, 3, 4)).toEqual([
      'trashed/main',
      'trashed/version',
      'trashed/version',
      'purged/main',
    ]);
  });
});

describe('purgeFrames { active: true } (Shift deletes for good)', () => {
  it('trashes the live card and purges it in one call: the main takes its versions', async () => {
    const w = setupCard();

    await expect(w.purgeFrames({ ids: [idOf(1)], active: true })).resolves.toMatchObject({
      purged: 3,
    });

    expect(stateOf(w, 1, 2, 3)).toEqual(['purged/main', 'purged/version', 'purged/version']);
  });

  it('with versionOnly takes one live version alone', async () => {
    const w = setupCard();

    await expect(
      w.purgeFrames({ ids: [idOf(2)], versionOnly: true, active: true }),
    ).resolves.toMatchObject({
      purged: 1,
    });

    expect(stateOf(w, 1, 2, 3)).toEqual(['active/main', 'purged/version', 'active/version']);
  });

  it('with versionOnly takes a live main alone: the card passes to its heir first', async () => {
    const w = setupCard();
    w.repo.setMain(idOf(3));

    await expect(
      w.purgeFrames({ ids: [idOf(3)], versionOnly: true, active: true }),
    ).resolves.toMatchObject({ purged: 1 });

    expect(stateOf(w, 1, 2, 3)).toEqual(['active/version', 'active/main', 'purged/version']);
  });

  it('is refused whole when a job reads one frame of the card: nothing is trashed or purged', async () => {
    const w = setupCard({ inUse: [idOf(3)] });

    await expect(w.purgeFrames({ ids: [idOf(1)], active: true })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'in-use', ids: [idOf(3)] },
    });

    expect(stateOf(w, 1, 2, 3)).toEqual(['active/main', 'active/version', 'active/version']);
  });

  it('leaves the card in the trash when the purge fails after it, so nothing is lost', async () => {
    const w = setupCard();
    const real = w.memory.remove.bind(w.memory);
    w.state.files = {
      ...w.memory,
      remove: (path) =>
        path.endsWith('pic1.png') ? Promise.reject(new Error('locked')) : real(path),
    };

    await expect(w.purgeFrames({ ids: [idOf(1)], active: true })).rejects.toThrow('locked');

    expect(stateOf(w, 1, 2, 3)).toEqual(['trashed/main', 'purged/version', 'purged/version']);
  });

  it('still refuses a live frame without active', async () => {
    const w = setupCard();

    await expect(w.purgeFrames({ ids: [idOf(1)] })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      details: { reason: 'not-trashed' },
    });
  });
});
