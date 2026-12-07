import { win32 } from 'node:path';

import { FrameSchema, parseFrameSidecar, sameFolder } from '@onart/contracts';

import { assertBelow } from '../domain/trash-path.ts';
import { messageOf, namesFrame } from './move-pair.ts';

import type { KeepJournal, KeepMark } from './keep-journal.ts';
import type { MoveWarn } from './move-pair.ts';
import type { FrameFiles, FrameRepository, TrashDisk } from './ports.ts';
import type { makeVolumeCheck } from './volumes.ts';
import type { TurnRepository } from '../../threads/index.ts';
import type { Frame } from '@onart/contracts';

/** What settling the keeps from the anonymous session needs: their record, the rows and turns, the disk. */
interface KeepDeps {
  readonly keeps: KeepJournal;
  readonly frames: Pick<FrameRepository, 'findById' | 'insert'>;
  /** The turns a finished keep's frame stands in. Absent: a keep whose row never came is left, not finished. */
  readonly turns?: Pick<TurnRepository, 'findById' | 'insert'> | undefined;
  readonly files: FrameFiles;
  readonly disk: Pick<TrashDisk, 'sha256'>;
  readonly warn?: MoveWarn | undefined;
}

/** What settling the keeps did: records cleared, keeps finished, our own files taken back, records left for the next start. */
interface KeepCounts {
  settled: number;
  finished: number;
  removed: number;
  waiting: number;
}

/**
 * The row the keep's sidecar describes, when it is the keep's own: it parses as a sidecar, names the frame and names the
 * recorded picture as its image. `undefined` otherwise (not there, not readable, another frame's).
 */
const rowOfSidecar = async (files: FrameFiles, mark: KeepMark): Promise<Frame | undefined> => {
  const text = await files.readText(mark.sidecar);
  if (text === undefined) {
    return undefined;
  }
  try {
    const sidecar = parseFrameSidecar(JSON.parse(text));
    if (sidecar.id !== mark.frameId || !sameFolder(sidecar.files.image.win, mark.image)) {
      return undefined;
    }
    // the row's shape drops what is the sidecar's alone (its version)
    return FrameSchema.parse({ ...sidecar, status: 'active' });
  } catch {
    return undefined; // not a sidecar of ours: nothing is proven
  }
};

/**
 * Gives a kept frame the turn it names when the keep stopped before that turn was written (`announce` runs after the row): an
 * `import` turn of the frame's own time and author, as a moved frame whose source turn is gone gets (`makeTwins`).
 */
const ensureTurn = (deps: KeepDeps, row: Frame): void => {
  if (deps.turns === undefined || deps.turns.findById(row.turnId) !== undefined) {
    return;
  }
  deps.turns.insert({
    kind: 'import',
    id: row.turnId,
    projectId: row.projectId,
    threadId: row.threadId,
    author: row.author,
    createdAt: row.createdAt,
  });
};

/** What became of a keep whose row never came. */
type Fate = 'finished' | 'taken-back' | 'left';

/**
 * Settles a keep whose row never came, below the target's root only. The picture is the user's only readable copy (the
 * session's key went with the studio), so a whole one (the recorded hash) is never taken back: with its sidecar it is
 * finished, its row inserted from the sidecar; without a readable sidecar both files stay, told to `warn`. A picture of
 * other bytes is not provably the keep's (it is written whole under a temp name, then renamed): it stays, told to `warn`.
 * No picture at all (the sidecar is written first): the keep's own sidecar is taken back.
 * @throws {AppError} `INTERNAL` when a path of the record is not below its root: nothing is touched then.
 */
const settleOrphan = async (deps: KeepDeps, mark: KeepMark): Promise<Fate> => {
  const { files, disk, warn } = deps;
  const image = assertBelow(mark.root, mark.image);
  const sidecar = assertBelow(mark.root, mark.sidecar);
  await files.removeTemps(win32.dirname(image));
  const named = { frameId: mark.frameId, image, sidecar };
  if (!(await files.exists(image))) {
    if (await namesFrame(files, sidecar, mark.frameId)) {
      await files.remove(sidecar);
      return 'taken-back';
    }
    return 'left';
  }
  if ((await disk.sha256(image)) !== mark.sha256) {
    warn?.(
      'a file lies where an interrupted keep wrote its picture, with other bytes: it stays',
      named,
    );
    return 'left';
  }
  const row = deps.turns === undefined ? undefined : await rowOfSidecar(files, mark);
  if (row === undefined) {
    warn?.(
      'an interrupted keep left its picture with no readable sidecar: both stay where they are',
      named,
    );
    return 'left';
  }
  ensureTurn(deps, row);
  deps.frames.insert(row);
  return 'finished';
};

/**
 * Settles the keeps from the anonymous session that were in flight when the studio stopped. The session is gone at a start (its
 * rows and its key lived in memory), so the keep is finished where it can be: a keep whose row stands in the studio's database
 * gets the turn it names if that never came, and its record is cleared; one whose row never came is settled by its files
 * (`settleOrphan`). A target whose drive is not there, or a step that fails, waits for the next start. Never throws.
 */
export const settleKeeps = async (
  deps: KeepDeps,
  isThere: ReturnType<typeof makeVolumeCheck>,
): Promise<KeepCounts> => {
  const counts: KeepCounts = { settled: 0, finished: 0, removed: 0, waiting: 0 };
  for (const mark of deps.keeps.list()) {
    try {
      const row = deps.frames.findById(mark.frameId);
      if (row === undefined) {
        const volumes = await Promise.all([isThere(mark.image), isThere(mark.sidecar)]);
        if (volumes.some((volume) => volume !== 'present')) {
          deps.warn?.(
            'a keep waits for a drive that is not there or not readable: the next start tries again',
            { frameId: mark.frameId },
          );
          counts.waiting += 1;
          continue;
        }
        const fate = await settleOrphan(deps, mark);
        counts.finished += fate === 'finished' ? 1 : 0;
        counts.removed += fate === 'taken-back' ? 1 : 0;
      } else {
        ensureTurn(deps, row);
      }
      deps.keeps.clear(mark.frameId);
      counts.settled += 1;
    } catch (error) {
      counts.waiting += 1;
      deps.warn?.('a keep could not be settled: the next start tries again', {
        frameId: mark.frameId,
        error: messageOf(error),
      });
    }
  }
  return counts;
};
