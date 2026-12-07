import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import { pathPairFromWindows } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { markedPicture, sealedFilesOver } from '../../testing/session-world.ts';
import { B, frameOf, SESSION, setupMove, T1 } from '../../testing/move-world.ts';
import { BANNER, BLANK, POSTER, refPath } from '../../testing/workspace-delete-world.ts';
import { purgeAsset } from '../../testing/purge-project-world.ts';
import { makeCrash } from '../testing/crash.ts';
import {
  makeMemoryAssets,
  makeMemoryFrameFiles,
  makeMemoryFrames,
  makeMemoryTrashDisk,
} from '../testing/index.ts';
import { makeReconcileMoves } from './reconcile-moves.ts';
import { makeMoveAssets } from './workspace-parts.ts';

import type { MoveWorld } from '../../testing/move-world.ts';
import type { Asset, Frame } from '@onart/contracts';

/** The next start over what the disk and the rows kept: the reconcile of file moves, as `prepareStoredData` runs it. */
const nextStart = (parts: Parameters<typeof makeReconcileMoves>[0]) => makeReconcileMoves(parts)();

describe('a reference’s move that a crash cut short', () => {
  const content = new Uint8Array([1, 2, 3, 4]);
  const sha = createHash('sha256').update(content).digest('hex');
  const at = (project: typeof BANNER): string => refPath(project, 'd');
  const mine = { ...purgeAsset('a', BANNER, at(BANNER), 'd'), sha256: sha };
  /** The sibling of another project that names the same file: a move copies it and leaves the source. */
  const sibling: Asset = { ...mine, id: 'ast_zzzzzzzzzz', projectId: BLANK.id };

  const flows = [
    ['a file carried', [mine], false],
    ['a file another project’s asset also names', [mine, sibling], false],
    ['a file the target already holds (adopted)', [mine], true],
  ] as const;

  const setup = (assetRows: readonly Asset[], targetHolds = false) => {
    const files = makeMemoryFrameFiles();
    const assets = makeMemoryAssets();
    for (const row of assetRows) {
      assets.insert(row);
    }
    files.disk.set(at(BANNER), { bytes: content });
    if (targetHolds) {
      files.disk.set(at(POSTER), { bytes: content });
    }
    for (const project of [BANNER, POSTER, BLANK]) {
      files.makeFolder(project.outputRoot.win);
    }
    return { files, assets, repo: makeMemoryFrames(), disk: makeMemoryTrashDisk(files) };
  };

  it.each(flows)(
    '%s: a crash after any write leaves every row’s file in place and no file without a row',
    async (_name, rows, targetHolds) => {
      const survey = setup(rows, targetHolds);
      const counted = makeCrash(survey.files, survey.repo);
      await makeMoveAssets({
        assets: counted.watch(survey.assets, ['markMove', 'reparent', 'remove']),
        files: counted.files,
        disk: survey.disk,
      })(BANNER, POSTER);
      const writes = counted.writes();
      expect(writes).toBeGreaterThan(targetHolds ? 1 : 2);

      for (let after = 1; after <= writes; after += 1) {
        for (const cut of [false, true]) {
          const w = setup(rows, targetHolds);
          const crash = makeCrash(w.files, w.repo);
          crash.dieAfter(after, cut);
          await makeMoveAssets({
            assets: crash.watch(w.assets, ['markMove', 'reparent', 'remove']),
            files: crash.files,
            disk: w.disk,
          })(BANNER, POSTER).catch(() => undefined);

          const report = await nextStart({
            frames: w.repo,
            assets: w.assets,
            files: w.files,
            disk: w.disk,
          });

          const where = `after write ${String(after)}, cut ${String(cut)}`;
          expect(report.waiting, where).toBe(0);
          expect(w.assets.moves.size, where).toBe(0);
          const named = new Set(w.assets.rows.map((row) => row.path.win));
          for (const row of w.assets.rows) {
            expect(w.files.disk.has(row.path.win), `${where}: ${row.path.win}`).toBe(true);
          }
          expect(
            [...w.files.disk.keys()].filter((path) => !named.has(path)),
            where,
          ).toEqual([]);
        }
      }
    },
  );

  it('refuses to move a reference whose earlier move still waits for the start to settle it', async () => {
    const w = setup([mine]);
    w.assets.markMove(mine.id, { from: at(BANNER), to: at(POSTER) });

    await expect(
      makeMoveAssets({ assets: w.assets, files: w.files, disk: w.disk })(BANNER, POSTER),
    ).rejects.toMatchObject({ code: 'CONFLICT', details: { reason: 'unsettled' } });

    expect(w.files.disk.has(at(BANNER))).toBe(true);
  });

  it('leaves no record that refuses a retry when the move failed with its source’s drive off', async () => {
    const away = { ...BANNER, outputRoot: pathPairFromWindows('Z:\\banner') };
    const w = setup([{ ...mine, path: pathPairFromWindows(at(away)) }]);
    w.files.disk.set(at(away), { bytes: content });
    w.files.unplug('Z:\\');
    const move = makeMoveAssets({ assets: w.assets, files: w.files, disk: w.disk });

    await expect(move(away, POSTER)).rejects.toThrow();
    expect(w.assets.moves.size).toBe(0);
    w.files.plug('Z:\\');

    await expect(move(away, POSTER)).resolves.toBe(1);
    expect(w.files.disk.has(at(POSTER))).toBe(true);
  });

  it('leaves an adopted reference’s source whose bytes differ from its file at the new place', async () => {
    const w = setup([{ ...mine, projectId: POSTER.id, path: pathPairFromWindows(at(POSTER)) }]);
    w.files.disk.set(at(POSTER), { bytes: content });
    w.files.disk.set(at(BANNER), { bytes: Uint8Array.of(7) });
    w.assets.markMove(mine.id, { from: at(BANNER), to: at(POSTER) });
    const warnings: string[] = [];

    const report = await nextStart({
      frames: w.repo,
      assets: w.assets,
      files: w.files,
      disk: w.disk,
      warn: (message) => warnings.push(message),
    });

    expect(report.duplicates).toBe(0);
    expect(w.files.disk.has(at(BANNER))).toBe(true);
    expect(warnings).toHaveLength(1);
  });
});

describe('a keep from the anonymous session that a crash cut short', () => {
  const container = `${SESSION.outputRoot.win}\\frm_0000000001.png`;
  const sessionFrame: Frame = frameOf(1, T1, {
    projectId: SESSION.id,
    files: { image: { win: container, wsl: '/x' }, sidecar: { win: container, wsl: '/x' } },
  });

  /** The move world holding one sealed session frame, and the keep it is put through. */
  const setupSealed = async () => {
    const w = setupMove([sessionFrame], { session: (disk) => sealedFilesOver(disk).pictures });
    w.memory.disk.delete(container);
    await w.session?.write(container, '{}', markedPicture());
    const keep = () => w.moveFrames({ ids: [sessionFrame.id], projectId: B.id });
    return { w, keep };
  };

  /** What the next start finds: the session is gone, so its row with it; the rows of the studio stay. */
  const restart = async (w: MoveWorld) => {
    for (const row of w.repo.rows.filter((one) => one.projectId === SESSION.id)) {
      w.repo.drop(row.id);
    }
    return nextStart({
      frames: w.repo,
      keeps: w.keeps,
      turns: w.turns,
      files: w.memory,
      disk: makeMemoryTrashDisk(w.memory),
      warn: (message, details) => w.warnings.push({ message, details }),
    });
  };

  /** The plain files of the target project: the ones a kept frame is made of. */
  const plainIn = (w: MoveWorld): string[] =>
    [...w.memory.disk.keys()].filter((path) => path.startsWith(B.outputRoot.win));

  it('leaves, after any write, the kept frame whole in its turn or no plain file of it at all', async () => {
    const survey = await setupSealed();
    const counted = makeCrash(survey.w.memory, survey.w.repo);
    survey.w.state.files = counted.files;
    survey.w.state.frames = counted.frames;
    Object.assign(survey.w.keeps, counted.watch(survey.w.keeps, ['record', 'clear']));
    await survey.keep();
    const writes = counted.writes();
    expect(writes).toBeGreaterThan(4);

    for (let after = 1; after <= writes; after += 1) {
      for (const cut of [false, true]) {
        const { w, keep } = await setupSealed();
        const crash = makeCrash(w.memory, w.repo);
        const live = { ...w.keeps };
        w.state.files = crash.files;
        w.state.frames = crash.frames;
        Object.assign(w.keeps, crash.watch(w.keeps, ['record', 'clear']));
        crash.dieAfter(after, cut);
        await keep().catch(() => undefined);
        crash.restart();
        w.state.files = w.memory;
        w.state.frames = w.repo;
        Object.assign(w.keeps, live);
        const whole = plainIn(w).some((path) =>
          isDeepStrictEqual(w.memory.disk.get(path)?.bytes, markedPicture()),
        );

        const report = await restart(w);

        const where = `after write ${String(after)}, cut ${String(cut)}`;
        expect(report.waiting, where).toBe(0);
        expect(w.keeps.list(), where).toEqual([]);
        const rows = w.repo.rows;
        const named = rows.flatMap((row) => [row.files.image.win, row.files.sidecar.win]);
        expect(plainIn(w).sort(), where).toEqual(named.sort());
        for (const row of rows) {
          expect(w.memory.disk.get(row.files.image.win)?.bytes, where).toEqual(markedPicture());
          expect(w.turns.findById(row.turnId)?.projectId, where).toBe(B.id);
        }
        // once the picture lay whole on disk, the keep is never lost
        expect(
          rows.some((row) => row.id === sessionFrame.id),
          where,
        ).toBe(whole);
      }
    }
  });

  it('leaves a file that is not the keep’s own where it lies, and still clears the record', async () => {
    const { w } = await setupSealed();
    const image = `${B.outputRoot.win}\\other.png`;
    w.keeps.record({
      frameId: sessionFrame.id,
      root: B.outputRoot.win,
      image,
      sidecar: `${B.outputRoot.win}\\other.json`,
      sha256: 'f'.repeat(64),
    });
    w.memory.disk.set(image, { bytes: Uint8Array.of(9, 9) });
    w.memory.disk.set(`${B.outputRoot.win}\\other.json`, { text: '{"id":"frm_0000000777"}' });
    w.memory.makeFolder(B.outputRoot.win);

    const report = await restart(w);

    expect(report.removed).toBe(0);
    expect(w.keeps.list()).toEqual([]);
    expect(plainIn(w)).toHaveLength(2);
  });

  it('leaves a whole kept picture and a sidecar it cannot read where they lie, with a warning', async () => {
    const { w } = await setupSealed();
    const image = `${B.outputRoot.win}\\kept.png`;
    const sidecar = `${B.outputRoot.win}\\kept.json`;
    w.memory.makeFolder(B.outputRoot.win);
    w.memory.disk.set(image, { bytes: markedPicture() });
    w.memory.disk.set(sidecar, { text: `{"id":"${sessionFrame.id}"` });
    w.keeps.record({
      frameId: sessionFrame.id,
      root: B.outputRoot.win,
      image,
      sidecar,
      sha256: createHash('sha256').update(markedPicture()).digest('hex'),
    });

    const report = await restart(w);

    expect(report).toMatchObject({ finished: 0, removed: 0, waiting: 0 });
    expect(plainIn(w).sort()).toEqual([sidecar, image].sort());
    expect(w.repo.findById(sessionFrame.id)).toBeUndefined();
    expect(w.warnings.map((one) => one.message)).toContainEqual(
      expect.stringContaining('no readable sidecar'),
    );
  });
});
