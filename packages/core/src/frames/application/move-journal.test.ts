import { describe, expect, it } from 'vitest';

import { A, B, T1, frameOf, setupMove } from '../../testing/move-world.ts';
import { idOf } from '../../testing/frame-actions-world.ts';
import { makeCrash } from '../testing/crash.ts';
import { makeMemoryTrashDisk } from '../testing/index.ts';
import { makeReconcileMoves } from './reconcile-moves.ts';

import type { MoveWorld } from '../../testing/move-world.ts';
import type { Frame } from '@onart/contracts';

/** The next start over the same disk and rows: the reconcile of file moves, as `prepareStoredData` runs it. */
const nextStart = (w: MoveWorld) =>
  makeReconcileMoves({
    frames: w.repo,
    files: w.memory,
    disk: makeMemoryTrashDisk(w.memory),
    warn: (message, details) => w.warnings.push({ message, details }),
  })();

/** After the next start every row's two files lie where the row says, nothing else lies anywhere, and no mark is left. */
const expectReachable = (w: MoveWorld): void => {
  expect(w.repo.moves.size).toBe(0);
  for (const row of w.repo.rows) {
    expect(w.memory.disk.has(row.files.image.win)).toBe(true);
    const text = w.memory.disk.get(row.files.sidecar.win)?.text ?? '';
    const sidecar = JSON.parse(text) as { id: string; files?: { image: { win: string } } };
    expect(sidecar.id).toBe(row.id);
    if (sidecar.files !== undefined) {
      expect(sidecar.files.image.win).toBe(row.files.image.win);
    }
  }
  expect(w.memory.disk.size).toBe(w.repo.rows.length * 2);
};

/** A frame of project B named like a stub of the card moved in the stub flow, so the stub cannot keep its name there. */
const taken: Frame = {
  ...frameOf(9, T1),
  projectId: B.id,
  files: {
    image: { win: 'E:\\bravo\\pic2.png', wsl: '/mnt/e/bravo/pic2.png' },
    sidecar: { win: 'E:\\bravo\\pic2.json', wsl: '/mnt/e/bravo/pic2.json' },
  },
};

interface Flow {
  readonly world: MoveWorld;
  readonly act: () => Promise<unknown>;
}

const flows: readonly [name: string, make: () => Promise<Flow>][] = [
  [
    'a trash',
    () => {
      const world = setupMove([frameOf(1, T1)]);
      return Promise.resolve({ world, act: () => world.trashFrames({ ids: [idOf(1)] }) });
    },
  ],
  [
    'a restore in place',
    async () => {
      const world = setupMove([frameOf(1, T1)]);
      await world.trashFrames({ ids: [idOf(1)] });
      return { world, act: () => world.restoreFrames({ ids: [idOf(1)] }) };
    },
  ],
  [
    'a restore into another project',
    async () => {
      const world = setupMove([frameOf(1, T1)]);
      await world.trashFrames({ ids: [idOf(1)] });
      return { world, act: () => world.restoreFrames({ ids: [idOf(1)], projectId: B.id }) };
    },
  ],
  [
    'a move',
    () => {
      const world = setupMove([frameOf(1, T1)]);
      return Promise.resolve({
        world,
        act: () => world.moveFrames({ ids: [idOf(1)], projectId: B.id }),
      });
    },
  ],
  [
    'the follow of a trashed version of a moved card',
    async () => {
      const world = setupMove([
        frameOf(1, T1),
        frameOf(2, T1, { cardId: idOf(1), main: false }),
        taken,
      ]);
      await world.trashFrames({ ids: [idOf(2)] });
      return { world, act: () => world.moveFrames({ ids: [idOf(1)], projectId: B.id }) };
    },
  ],
];

describe('the journal of a file move (a crash between its steps)', () => {
  it.each(flows)(
    '%s: a crash after any write leaves every frame reachable at the next start',
    async (_name, make) => {
      const survey = await make();
      const counted = makeCrash(survey.world.memory, survey.world.repo);
      survey.world.state.files = counted.files;
      survey.world.state.frames = counted.frames;
      await survey.act();
      const writes = counted.writes();
      expect(writes).toBeGreaterThan(2);

      for (let after = 1; after <= writes; after += 1) {
        for (const cut of [false, true]) {
          const { world, act } = await make();
          const crash = makeCrash(world.memory, world.repo);
          world.state.files = crash.files;
          world.state.frames = crash.frames;
          crash.dieAfter(after, cut);
          await act().catch(() => undefined);
          crash.restart();
          world.state.files = world.memory;
          world.state.frames = world.repo;

          const report = await nextStart(world);

          expect(report.waiting, `after write ${String(after)}, cut ${String(cut)}`).toBe(0);
          expectReachable(world);
        }
      }
    },
  );

  it('leaves no mark and no stray file after a move that failed and was undone', async () => {
    const w = setupMove([frameOf(1, T1)]);
    const write = w.memory.writeText.bind(w.memory);
    w.state.files = {
      ...w.memory,
      writeText: (path, text) =>
        path.startsWith('E:\\bravo')
          ? Promise.reject(new Error('the disk refused'))
          : write(path, text),
    };

    await expect(w.moveFrames({ ids: [idOf(1)], projectId: B.id })).rejects.toThrow('refused');

    expect(w.repo.moves.size).toBe(0);
    expect(w.repo.findById(idOf(1))?.projectId).toBe(A.id);
    expect(w.memory.disk.has('E:\\alpha\\pic1.png')).toBe(true);
  });

  it('keeps the mark of a move whose files will not go back, for the next start to finish', async () => {
    const w = setupMove([frameOf(1, T1)]);
    const real = w.memory.moveIn.bind(w.memory);
    let moved = 0;
    w.state.files = {
      ...w.memory,
      // the sidecar's write fails, and then the image will not go back
      moveIn: (source, target) => {
        moved += 1;
        return moved > 2 ? Promise.reject(new Error('locked')) : real(source, target);
      },
      writeText: () => Promise.reject(new Error('the disk refused')),
    };

    await expect(w.moveFrames({ ids: [idOf(1)], projectId: B.id })).rejects.toThrow('refused');

    expect(w.repo.moves.get(idOf(1))?.from?.image).toBe('E:\\alpha\\pic1.png');
    w.state.files = w.memory;
    await nextStart(w);
    expectReachable(w);
    expect(w.memory.disk.has('E:\\alpha\\pic1.png')).toBe(true);
  });

  describe('the reconcile', () => {
    /** A trash cut after its image moved: the row still names the old place, the image lies in the trash. */
    const imageInTrash = async () => {
      const w = setupMove([frameOf(1, T1)]);
      const crash = makeCrash(w.memory, w.repo);
      w.state.files = crash.files;
      w.state.frames = crash.frames;
      crash.dieAfter(2); // the mark, then the image
      await w.trashFrames({ ids: [idOf(1)] }).catch(() => undefined);
      crash.restart();
      w.state.files = w.memory;
      w.state.frames = w.repo;
      const { to } = w.repo.moves.get(idOf(1)) ?? { to: undefined };
      return { w, to };
    };

    it('waits while the drive of a target is not there, then puts the file back', async () => {
      const { w, to } = await imageInTrash();
      expect(w.memory.disk.has(to?.image ?? '')).toBe(true);
      w.memory.unplug('E:\\');

      const waiting = await nextStart(w);

      expect(waiting).toMatchObject({ waiting: 1, settled: 0 });
      expect(w.repo.moves.size).toBe(1);
      w.memory.plug('E:\\');
      expect(await nextStart(w)).toMatchObject({ settled: 1, movedBack: 1, waiting: 0 });
      expectReachable(w);
    });

    it('refuses a move of a frame whose mark stays, and a purge of it', async () => {
      const { w } = await imageInTrash();
      w.memory.unplug('E:\\');
      await nextStart(w);
      await expect(w.moveFrames({ ids: [idOf(1)], projectId: B.id })).rejects.toMatchObject({
        details: { reason: 'unreachable' },
      });
      w.memory.plug('E:\\');

      await expect(w.moveFrames({ ids: [idOf(1)], projectId: B.id })).rejects.toMatchObject({
        code: 'CONFLICT',
        details: { reason: 'unsettled' },
      });
      await expect(w.trashFrames({ ids: [idOf(1)] })).rejects.toMatchObject({
        details: { reason: 'unsettled' },
      });
      expect(w.repo.moves.size).toBe(1);
    });

    it('removes a copy at the target when the file at the old place is the same one', async () => {
      const w = setupMove([frameOf(1, T1)]);
      const crash = makeCrash(w.memory, w.repo);
      w.state.files = crash.files;
      w.state.frames = crash.frames;
      crash.dieAfter(2, true); // the image was linked into the trash and never unlinked
      await w.trashFrames({ ids: [idOf(1)] }).catch(() => undefined);
      crash.restart();
      w.state.files = w.memory;
      w.state.frames = w.repo;
      expect(w.memory.disk.size).toBe(3);

      expect(await nextStart(w)).toMatchObject({ duplicates: 1 });

      expectReachable(w);
    });

    it('leaves both files, and warns, when the target holds a different one', async () => {
      const { w, to } = await imageInTrash();
      w.memory.disk.set('E:\\alpha\\pic1.png', { bytes: new Uint8Array([7]) });

      await nextStart(w);

      expect(w.memory.disk.has(to?.image ?? '')).toBe(true);
      expect(w.memory.disk.has('E:\\alpha\\pic1.png')).toBe(true);
      expect(w.warnings.map((one) => one.message)).toContain(
        'a file of an interrupted move differs from the one at the target: both stay',
      );
      expect(w.repo.moves.size).toBe(0);
    });

    it('does not move back a file at the target that is not the frame own', async () => {
      const { w, to } = await imageInTrash();
      const target = to?.image ?? '';
      w.memory.disk.set(target, { bytes: new Uint8Array([7]) });

      expect(await nextStart(w)).toMatchObject({ movedBack: 0 });

      expect(w.memory.disk.has(target)).toBe(true);
      expect(w.memory.disk.has('E:\\alpha\\pic1.png')).toBe(false);
      expect(w.warnings.map((one) => one.message)).toContain(
        'the target of an interrupted move holds a file of another owner: it stays',
      );
    });

    it('removes the temp files a crash left beside the target', async () => {
      const { w, to } = await imageInTrash();
      const temp = `${to?.image ?? ''}.0a1b2c3d.part`;
      w.memory.disk.set(temp, { bytes: new Uint8Array([1]) });

      expect(await nextStart(w)).toMatchObject({ temps: 1 });

      expect(w.memory.disk.has(temp)).toBe(false);
    });
  });
});
