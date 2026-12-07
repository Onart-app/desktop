import { win32 } from 'node:path';

import {
  FrameSchema,
  FrameSidecarSchema,
  pathPairFromWindows,
  SIDECAR_VERSION,
} from '@onart/contracts';

import { conflictRefusal, placeBlock } from '../../system/index.ts';
import { copyName, joinWindows, pickFreeName } from '../domain/frame-name.ts';
import { inSession, markedFrame, needFrames, refuseInactive } from './frame-lookup.ts';
import { sidecarText } from './move-pair.ts';
import { makeVolumeCheck } from './volumes.ts';

import type { FrameLock } from './frame-lock.ts';
import type { FrameFiles, FrameRepository } from './ports.ts';
import type { EventBus } from '../../events/index.ts';
import type { ProjectRepository, WorkspaceRepository } from '../../projects/index.ts';
import type { Clock, IdGen } from '../../system/index.ts';
import type {
  Frame,
  FrameId,
  FramesChanged,
  FramesDuplicateRefused,
  FramesIdsInput,
} from '@onart/contracts';

/** What `frames.duplicate` needs. */
export interface DuplicateFramesDeps {
  frames: FrameRepository;
  files: FrameFiles;
  /** With `workspaces`: tells a frame of the anonymous session, whose sealed file has no copy beside it. */
  projects: Pick<ProjectRepository, 'findById'>;
  workspaces: Pick<WorkspaceRepository, 'findById'>;
  ids: IdGen;
  clock: Clock;
  /** Gets `frame.created` per copy, then `frames.reordered` per project. */
  bus: EventBus;
  /** The frame actions' lock: the copy runs alone, so no other writer takes a place or a name meanwhile. */
  lock: FrameLock;
}

/** A copy whose files are in place and whose row is not yet written. */
interface Prepared {
  readonly source: Frame;
  readonly row: Frame;
  /** The copy's two files: removed again when the call fails before the row is written. */
  readonly written: readonly string[];
}

/** A refusal of `frames.duplicate` with its typed `reason`; `ids` are the frames it is about. */
const refusal = (reason: FramesDuplicateRefused['reason'], ids: readonly FrameId[], line: string) =>
  conflictRefusal(reason, `${String(ids.length)} frame(s) ${line}: nothing was copied`, {
    ids: [...ids],
  });

/**
 * Refuses a copy of pictures on a drive that is not there (`unreachable`) or did not answer (`unreadable`, the picture may well be
 * there; first, as a purge words it), before any file is written.
 * @throws {AppError} `CONFLICT` with `ids` of those frames.
 */
const refuseLostDrive = async (
  files: Pick<FrameFiles, 'exists'>,
  sources: readonly Frame[],
): Promise<void> => {
  const isThere = makeVolumeCheck(files);
  const states = await Promise.all(
    sources.map(async (frame) => ({ id: frame.id, state: await isThere(frame.files.image.win) })),
  );
  for (const [state, line] of [
    ['unreadable', 'lie on a drive that could not be read'],
    ['absent', 'lie on a drive that is not there'],
  ] as const) {
    const ids = states.filter((one) => one.state === state).map((one) => one.id);
    if (ids.length > 0) {
      throw refusal(state === 'absent' ? 'unreachable' : 'unreadable', ids, line);
    }
  }
};

/**
 * The frames `frames.duplicate` names, checked before anything is written.
 * @throws {AppError} `NOT_FOUND` for an unknown id; `INVALID_INPUT` (`id`, `status`) for a frame that is not active; `CONFLICT`
 * (`session`, `unreachable`, `unreadable`) as `FramesDuplicateRefused` says.
 */
const checked = async (deps: DuplicateFramesDeps, input: FramesIdsInput): Promise<Frame[]> => {
  const sources = needFrames(deps.frames, input.ids);
  refuseInactive(sources, 'only an active frame is copied');
  const sealed = sources.filter((frame) => inSession(deps, frame)).map((frame) => frame.id);
  if (sealed.length > 0) {
    throw refusal('session', sealed, 'belong to the anonymous session, whose pictures are sealed');
  }
  await refuseLostDrive(deps.files, sources);
  return sources;
};

/**
 * Puts the copy of `source` in the files beside it, under the first free `<name>_copy[_vN]`, and builds its row: the source's whole
 * sidecar with a new id, new files and the time now; the marks, the card and the place are the index's and stay behind.
 * `reserved` holds the names this call took already (their rows are not written yet), so two copies never share one.
 */
const placeFiles = async (
  deps: DuplicateFramesDeps,
  source: Frame,
  reserved: Set<string>,
  made: string[],
): Promise<Prepared> => {
  const { files, frames } = deps;
  const from = source.files.image.win;
  const folder = win32.dirname(from);
  const extension = win32.extname(from);
  const key = (name: string) => `${source.projectId}/${name}`;
  const name = await pickFreeName(
    copyName(win32.basename(from, extension)),
    async (candidate) =>
      reserved.has(key(candidate)) ||
      frames.baseNameTaken(source.projectId, candidate) ||
      (await files.exists(joinWindows(folder, `${candidate}${extension}`))) ||
      (await files.exists(joinWindows(folder, `${candidate}.json`))),
  );
  reserved.add(key(name));
  const image = joinWindows(folder, `${name}${extension}`);
  const sidecar = joinWindows(folder, `${name}.json`);
  // the sidecar's parse drops the index fields (marks, card, place), so the copy starts clean
  const row = FrameSchema.parse({
    ...FrameSidecarSchema.parse({
      ...source,
      sidecarVersion: SIDECAR_VERSION,
      id: deps.ids.next('frame'),
      files: { image: pathPairFromWindows(image), sidecar: pathPairFromWindows(sidecar) },
      createdAt: deps.clock.now().toISOString(),
    }),
    status: 'active',
  });
  await files.copyIn(from, image, { failIfExists: true });
  made.push(image);
  await files.writeText(sidecar, sidecarText(row));
  made.push(sidecar);
  return { source, row, written: [image, sidecar] };
};

/**
 * Puts the new frame `row` right after `source` in the project's own order (a version stands for its card's main, the row that holds
 * the place): a copy or a crop beside its original.
 */
export const placeAfterOriginal = (
  frames: FrameRepository,
  { source, row }: { readonly source: Frame; readonly row: Frame },
): void => {
  const anchor = markedFrame(frames, source).id;
  const rows = frames.listOrder(row.projectId);
  if (rows.some((held) => held.id === anchor)) {
    const writes = placeBlock(rows, [row.id], { after: anchor });
    if (writes.length > 0) {
      frames.setPositions(writes);
    }
  }
};

/** Removes files a failed call made; a file that will not go stays (the caller's error is what is reported). */
export const discard = async (files: FrameFiles, paths: readonly string[]): Promise<void> => {
  for (const path of paths) {
    await files.remove(path).catch(() => undefined);
  }
};

/** Answers `frames.duplicate`: the copies, in input order. */
export type DuplicateFrames = (input: FramesIdsInput) => Promise<FramesChanged>;

/** Puts every copy's files in place; a failure removes what this call made and rethrows. */
const placeAllFiles = async (
  deps: DuplicateFramesDeps,
  sources: readonly Frame[],
): Promise<Prepared[]> => {
  const made: string[] = [];
  const reserved = new Set<string>();
  const prepared: Prepared[] = [];
  try {
    for (const source of sources) {
      prepared.push(await placeFiles(deps, source, reserved, made));
    }
  } catch (error) {
    await discard(deps.files, made);
    throw error;
  }
  return prepared;
};

/** Tells the gallery of new frames whose rows are in: `frame.created` per frame, then `frames.reordered` per project. */
export const announce = (bus: EventBus, rows: readonly Frame[]): void => {
  for (const row of rows) {
    bus.publish({ type: 'frame.created', data: row });
  }
  for (const projectId of new Set(rows.map((row) => row.projectId))) {
    bus.publish({ type: 'frames.reordered', data: { projectId } });
  }
};

/**
 * Drops the rows of `inserted`, last first, and returns those that would not go (a row that stays keeps its files). The
 * repository has no transaction over several `insert`s (each is one of its own), so a failed batch is undone row by row.
 */
const dropRows = (frames: FrameRepository, inserted: readonly Prepared[]): Prepared[] => {
  const stuck: Prepared[] = [];
  for (const copy of [...inserted].reverse()) {
    try {
      frames.drop(copy.row.id);
    } catch {
      stuck.push(copy); // the row is still there, so the gallery is told of it and its files stay
    }
  }
  return stuck;
};

/**
 * Writes the rows, each placed right after its original in the same synchronous step (no `await` between a read of the order and
 * its write). All rows or none: a failure drops the rows already written, removes the files of every copy that has no row and
 * rethrows; a row that cannot be dropped stays with its files and is announced like a copy that succeeded.
 */
const writeRows = async (
  deps: DuplicateFramesDeps,
  prepared: readonly Prepared[],
): Promise<void> => {
  const inserted: Prepared[] = [];
  try {
    for (const copy of prepared) {
      deps.frames.insert(copy.row);
      inserted.push(copy);
      placeAfterOriginal(deps.frames, copy);
    }
  } catch (error) {
    const stuck = dropRows(deps.frames, inserted);
    await discard(
      deps.files,
      prepared.filter((copy) => !stuck.includes(copy)).flatMap((copy) => copy.written),
    );
    announce(
      deps.bus,
      stuck.map(({ row }) => row),
    );
    throw error;
  }
};

/**
 * Builds the body of `frames.duplicate`: every active frame named gets a copy in its own project. The picture is copied beside the
 * original (same folder and extension) under `copyName` and the sidecar is written with it; the row carries the original's whole
 * sidecar (prompt, seed, model, refs, turn, author…) with a new id, new files and `createdAt` now, so it starts with no vote, no star, no
 * comment, no collection and no versions, as a card of one. Every file is in place before any row is written; a failure removes the
 * files this call made (a file that was there already is never touched), drops any row written and rethrows. Then `frame.created`
 * per copy and one `frames.reordered` per project follow. It runs under
 * `deps.lock`; the caller adds the gallery-move guard.
 * @throws {AppError} as `checked` says.
 */
export const makeDuplicateFrames =
  (deps: DuplicateFramesDeps): DuplicateFrames =>
  (input) =>
    deps.lock(async () => {
      const prepared = await placeAllFiles(deps, await checked(deps, input));
      await writeRows(deps, prepared);
      const items = prepared.map(({ row }) => row);
      announce(deps.bus, items);
      return { items };
    });
