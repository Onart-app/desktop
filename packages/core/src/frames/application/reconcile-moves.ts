import { win32 } from 'node:path';

import { sameFolder } from '@onart/contracts';

import { messageOf, namesFrame, sidecarText } from './move-pair.ts';
import { settleKeeps } from './reconcile-keeps.ts';
import { makeVolumeCheck } from './volumes.ts';

import type { KeepJournal } from './keep-journal.ts';
import type { MoveWarn } from './move-pair.ts';
import type {
  AssetRepository,
  FrameFiles,
  FrameRepository,
  TrashDisk,
  TrashMoveTarget,
} from './ports.ts';
import type { TurnRepository } from '../../threads/index.ts';
import type { Asset, Frame } from '@onart/contracts';

/** What the reconcile of file moves stands on: the rows that hold the journal, the disk, and a way to compare two images. */
export interface ReconcileDeps {
  readonly frames: Pick<FrameRepository, 'listMoves' | 'markMove' | 'findById' | 'insert'>;
  /** The rows of references, which journal their file's move the way frames do. Absent: none is settled. */
  readonly assets?: Pick<AssetRepository, 'listMoves' | 'markMove' | 'findByPath'> | undefined;
  /** The keeps from the anonymous session that were in flight. Absent: none is settled. */
  readonly keeps?: KeepJournal | undefined;
  /** The turns a finished keep's frame stands in (`settleKeeps`). Absent: a keep whose row never came is left, not finished. */
  readonly turns?: Pick<TurnRepository, 'findById' | 'insert'> | undefined;
  readonly files: FrameFiles;
  readonly disk: Pick<TrashDisk, 'sha256'>;
  /** Hears what stays unsettled (a drive that is not there, two different files, a step that failed); logged by the composition root. */
  readonly warn?: MoveWarn | undefined;
}

/** What one reconcile did, as counts. */
export interface ReconcileReport {
  /** Marks cleared: every file of the frame lies where its row says. */
  readonly settled: number;
  /** Files put back where their row names them. */
  readonly movedBack: number;
  /** Copies removed from the target: a crash between a move's link and its unlink left a file in two places. */
  readonly duplicates: number;
  /** Marks left for the next start: a drive is not there, or a step failed. */
  readonly waiting: number;
  /** Temp files a crash left beside the targets, removed. */
  readonly temps: number;
  /** Keeps from the anonymous session whose row never came, finished from their sidecar. */
  readonly finished: number;
  /** Sidecars of a keep from the anonymous session whose picture never came, taken back. */
  readonly removed: number;
}

/**
 * What a mark moves: a frame or a reference. Its `sha256` is its image's hash; `sidecar` is the text its sidecar holds by the
 * row (a reference has none); `named` says whom a warning is about.
 */
interface Owner {
  readonly id: string;
  readonly sha256: string;
  readonly sidecar?: string;
  readonly named: Record<string, unknown>;
}

/** One file of a mark: what it is, where it lies by the row (`from`) and where the move was taking it (`to`). */
interface Pair {
  readonly kind: 'image' | 'sidecar';
  readonly from: string;
  readonly to: string;
}

/** The two files of a mark, image first. */
const pairsOf = (from: TrashMoveTarget, to: TrashMoveTarget): Pair[] => [
  { kind: 'image', from: from.image, to: to.image },
  { kind: 'sidecar', from: from.sidecar, to: to.sidecar },
];

/** Whether the files at `from` and `to` are one file: images by their bytes' hash, sidecars by naming the same frame. */
const sameFile = async (deps: ReconcileDeps, owner: Owner, pair: Pair): Promise<boolean> => {
  if (pair.kind === 'sidecar') {
    return (
      (await namesFrame(deps.files, pair.from, owner.id)) &&
      (await namesFrame(deps.files, pair.to, owner.id))
    );
  }
  const [source, copy] = await Promise.all([
    deps.disk.sha256(pair.from),
    deps.disk.sha256(pair.to),
  ]);
  return source !== undefined && source === copy;
};

/**
 * Whether the file at `to` is this owner's: an image holds the row's bytes, a sidecar names the frame. A mark that waited for a
 * drive may find another frame's file at a target that was free when the move began; that one is not moved back.
 */
const isOwnAtTarget = async (deps: ReconcileDeps, owner: Owner, pair: Pair): Promise<boolean> =>
  pair.kind === 'sidecar'
    ? namesFrame(deps.files, pair.to, owner.id)
    : (await deps.disk.sha256(pair.to)) === owner.sha256;

/** What happened to one file. */
type Outcome = 'in-place' | 'moved-back' | 'duplicate';

/**
 * Settles one file of a mark. At `from` only, or at neither: nothing (the row names `from`). At `to` only: back to `from`, never
 * over a file (a sidecar gets the row's text again). At both: a verified copy (`sameFile`) is the one thing removed, the copy at
 * `to`; two different files both stay, `from` being the row's. `to` is removed only when `from` holds the same file; `from` never.
 */
const settleFile = async (deps: ReconcileDeps, owner: Owner, pair: Pair): Promise<Outcome> => {
  const { files } = deps;
  const [atFrom, atTo] = [await files.exists(pair.from), await files.exists(pair.to)];
  if (sameFolder(pair.from, pair.to) || !atTo) {
    return 'in-place';
  }
  let outcome: Outcome = 'in-place';
  if (!atFrom && !(await isOwnAtTarget(deps, owner, pair))) {
    deps.warn?.('the target of an interrupted move holds a file of another owner: it stays', {
      ...owner.named,
      to: pair.to,
    });
  } else if (!atFrom) {
    await files.moveIn(pair.to, pair.from);
    outcome = 'moved-back';
  } else if (await sameFile(deps, owner, pair)) {
    await files.remove(pair.to);
    outcome = 'duplicate';
  } else {
    deps.warn?.('a file of an interrupted move differs from the one at the target: both stay', {
      ...owner.named,
      from: pair.from,
      to: pair.to,
    });
  }
  if (outcome !== 'in-place' && pair.kind === 'sidecar' && owner.sidecar !== undefined) {
    // the text that travelled with the file names the target: the row's is the truth
    await files.writeText(pair.from, owner.sidecar);
  }
  return outcome;
};

/** The folder a file lies in. */
const folderOf = (path: string): string => win32.dirname(path);

/** One mark to settle: whom it moves, its files, where the row names the first (`rowImage`), and how its record is cleared. */
interface Mark {
  readonly owner: Owner;
  /** The files, the image first. */
  readonly pairs: readonly Pair[];
  readonly rowImage: string;
  readonly clear: () => void;
  /** What a mark whose row already names the target still owes (an adopted reference's source); how many files went. */
  readonly leftover?: () => Promise<number>;
}

/** What settling a mark did to the files. */
interface Counts {
  movedBack: number;
  duplicates: number;
  temps: number;
}

/** Whether the row already names the target of its first file: it followed its files (the mark outlived its clear), nothing goes back. */
const rowFollowed = (pairs: readonly Pair[], rowImage: string): boolean => {
  const [first] = pairs;
  return first !== undefined && sameFolder(rowImage, first.to) && !sameFolder(first.from, first.to);
};

/**
 * Settles one mark: the volumes of all its paths must be there (else the mark waits), then each file is settled and the mark is
 * cleared. A row that already names the target (`to`) is settled as it stands.
 * @returns the counts of this mark, or `undefined` when it waits
 */
const settleMark = async (
  deps: ReconcileDeps,
  isThere: ReturnType<typeof makeVolumeCheck>,
  { owner, pairs, rowImage, clear, leftover }: Mark,
): Promise<Counts | undefined> => {
  for (const path of pairs.flatMap((pair) => [pair.from, pair.to])) {
    const volume = await isThere(path);
    if (volume !== 'present') {
      // `volume` tells the log which: a drive that is not there, or one that did not answer
      deps.warn?.(
        'a file move waits for a drive that is not there or not readable: the next start tries again',
        { ...owner.named, path, volume },
      );
      return undefined;
    }
  }
  let temps = 0;
  for (const folder of new Set(pairs.map((pair) => folderOf(pair.to)))) {
    temps += await deps.files.removeTemps(folder);
  }
  const counts = { movedBack: 0, duplicates: 0, temps };
  const followed = rowFollowed(pairs, rowImage);
  for (const pair of followed ? [] : pairs) {
    const outcome = await settleFile(deps, owner, pair);
    counts.movedBack += outcome === 'moved-back' ? 1 : 0;
    counts.duplicates += outcome === 'duplicate' ? 1 : 0;
  }
  if (followed && leftover !== undefined) {
    counts.duplicates += await leftover();
  }
  clear();
  return counts;
};

/** The mark of a frame's journal: its two files, and the row's own sidecar text. */
const frameMark = (
  deps: ReconcileDeps,
  { frame, from, to }: { frame: Frame; from: TrashMoveTarget; to: TrashMoveTarget },
): Mark => ({
  owner: {
    id: frame.id,
    sha256: frame.imageSha256,
    sidecar: sidecarText(frame),
    named: { frameId: frame.id },
  },
  pairs: pairsOf(from, to),
  rowImage: frame.files.image.win,
  clear: () => {
    deps.frames.markMove(frame.id, undefined);
  },
});

/**
 * The source an adopted reference left (its row already names the file at the target, recorded with `reparent`): removed only
 * when no row names it and it holds the bytes of the row's file at its new place, as a verified move's source is; else it stays,
 * told to `warn` when no row names it.
 * @returns how many files went
 */
const settleAdoptedSource = async (
  deps: ReconcileDeps,
  assets: Pick<AssetRepository, 'findByPath'>,
  { asset, move }: { asset: Asset; move: { from: string; to: string } },
): Promise<number> => {
  const { files, disk } = deps;
  const left =
    !sameFolder(move.from, asset.path.win) &&
    (await files.exists(move.from)) &&
    // a file another row names (a copy left for a sibling) is that row's
    assets.findByPath(move.from).length === 0;
  if (!left) {
    return 0;
  }
  const [source, placed] = await Promise.all([disk.sha256(move.from), disk.sha256(asset.path.win)]);
  if (source === undefined || source !== placed || source !== asset.sha256) {
    deps.warn?.(
      'the source of an adopted reference differs from its file at the new place: it stays',
      {
        assetId: asset.id,
        from: move.from,
        to: asset.path.win,
      },
    );
    return 0;
  }
  await files.remove(move.from);
  return 1;
};

/** The mark of a reference's journal: its one file, by the hash the row holds. */
const assetMark = (
  deps: ReconcileDeps,
  assets: Pick<AssetRepository, 'markMove' | 'findByPath'>,
  found: { asset: Asset; move: { from: string; to: string } },
): Mark => {
  const { asset, move } = found;
  return {
    owner: { id: asset.id, sha256: asset.sha256, named: { assetId: asset.id } },
    pairs: [{ kind: 'image', from: move.from, to: move.to }],
    rowImage: asset.path.win,
    clear: () => {
      assets.markMove(asset.id, undefined);
    },
    leftover: () => settleAdoptedSource(deps, assets, found),
  };
};

/** Adds what settling one mark did to the report; a mark that waits or fails counts as waiting. */
const tally = (report: Tally, counts: Counts | undefined): void => {
  if (counts === undefined) {
    report.waiting += 1;
    return;
  }
  report.settled += 1;
  report.movedBack += counts.movedBack;
  report.duplicates += counts.duplicates;
  report.temps += counts.temps;
};

/** The report while it is being counted. */
type Tally = { -readonly [K in keyof ReconcileReport]: ReconcileReport[K] };

/**
 * Builds the reconcile of file moves, run once at start after the folder repair and before anything is served: every row that
 * records a move of its files (a frame's mark with `from`, a reference's) is put right, and every keep from the anonymous session
 * that was in flight is settled (`settleKeeps`), so a crash between a move's steps never loses track of a file.
 * Back, not forward: the act never answered the user, and going back needs only the mark. Per file: where it lies decides
 * (`settleFile`); the mark is cleared once its files are settled. A mark whose drive is not there, or whose step fails, stays and
 * is tried again at the next start; meanwhile a move of that frame or reference is refused (`refuseUnsettled`), a purge too (`purge-reach`). Never throws.
 */
export const makeReconcileMoves = (deps: ReconcileDeps) => async (): Promise<ReconcileReport> => {
  const isThere = makeVolumeCheck(deps.files);
  const report: Tally = {
    settled: 0,
    movedBack: 0,
    duplicates: 0,
    waiting: 0,
    temps: 0,
    finished: 0,
    removed: 0,
  };
  const { assets } = deps;
  const marks: { named: Record<string, unknown>; mark: () => Mark }[] = [
    ...deps.frames.listMoves().flatMap(({ frame, from, to }) =>
      // a mark with no `from` is a record of an earlier build's start move: nothing is put back from it
      from === undefined
        ? []
        : [{ named: { frameId: frame.id }, mark: () => frameMark(deps, { frame, from, to }) }],
    ),
    ...(assets === undefined
      ? []
      : assets.listMoves().map((found) => ({
          named: { assetId: found.asset.id },
          mark: () => assetMark(deps, assets, found),
        }))),
  ];
  for (const { named, mark } of marks) {
    try {
      tally(report, await settleMark(deps, isThere, mark()));
    } catch (error) {
      report.waiting += 1;
      deps.warn?.('a file move could not be settled: the next start tries again', {
        ...named,
        error: messageOf(error),
      });
    }
  }
  if (deps.keeps !== undefined) {
    const kept = await settleKeeps({ ...deps, keeps: deps.keeps }, isThere);
    report.settled += kept.settled;
    report.finished += kept.finished;
    report.removed += kept.removed;
    report.waiting += kept.waiting;
  }
  return report;
};
