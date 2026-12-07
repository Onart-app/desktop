import { describe, expect, it } from 'vitest';

import { idOf } from '../../testing/frame-actions-world.ts';
import { SESSION, T1, frameOf, setupMove } from '../../testing/move-world.ts';

import type { Frame } from '@onart/contracts';

/** The anonymous session's frames: no vote, favourite or trash; `purge` is their delete. */
const sessionFrame = (n: number, over: Partial<Frame> = {}): Frame => {
  const dir = 'E:\\anonymous-session';
  const wsl = '/mnt/e/anonymous-session';
  return frameOf(n, T1, {
    projectId: SESSION.id,
    files: {
      image: { win: `${dir}\\pic${String(n)}.png`, wsl: `${wsl}/pic${String(n)}.png` },
      sidecar: { win: `${dir}\\pic${String(n)}.json`, wsl: `${wsl}/pic${String(n)}.json` },
    },
    ...over,
  });
};

describe('a frame of the anonymous session', () => {
  it.each([
    ['a vote', (w: ReturnType<typeof setupMove>) => w.voteFrames({ ids: [idOf(1)], vote: 'like' })],
    [
      'a favourite',
      (w: ReturnType<typeof setupMove>) => w.favoriteFrames({ ids: [idOf(1)], favorite: true }),
    ],
    ['the trash', (w: ReturnType<typeof setupMove>) => w.trashFrames({ ids: [idOf(1)] })],
  ])(
    'takes no %s: CONFLICT anonymous, nothing changes, even with a normal frame beside it',
    async (_, act) => {
      const w = setupMove([frameOf(2, T1), sessionFrame(1)]);

      await expect(act(w)).rejects.toMatchObject({
        code: 'CONFLICT',
        details: { reason: 'anonymous' },
      });
      expect(w.repo.findById(idOf(1))).toMatchObject({ status: 'active', projectId: SESSION.id });
      expect(w.repo.findById(idOf(1))?.vote).toBeUndefined();
      expect(w.bus.events).toEqual([]);
    },
  );

  it('is deleted by purge while active: its files and previews go, the row is purged, nothing is journaled', async () => {
    const w = setupMove([sessionFrame(1), frameOf(2, T1)]);
    const image = sessionFrame(1).files.image.win;

    await expect(w.purgeFrames({ ids: [idOf(1)] })).resolves.toEqual({ purged: 1, ids: [idOf(1)] });

    expect(w.repo.findById(idOf(1))?.status).toBe('purged');
    expect(w.memory.disk.has(image)).toBe(false);
    expect(w.memory.disk.has(sessionFrame(1).files.sidecar.win)).toBe(false);
    expect(w.journal.entries).toEqual([]);
  });

  it('leaves a normal active frame to the old purge rule: refused, not in the trash', async () => {
    const w = setupMove([frameOf(1, T1)]);

    await expect(w.purgeFrames({ ids: [idOf(1)] })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    expect(w.repo.findById(idOf(1))?.status).toBe('active');
  });
});
