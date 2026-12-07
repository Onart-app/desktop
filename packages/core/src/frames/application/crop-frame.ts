import { win32 } from 'node:path';

import {
  AppError,
  CROP_MODE,
  FrameSchema,
  FrameSidecarSchema,
  pathPairFromWindows,
  SIDECAR_VERSION,
} from '@onart/contracts';

import { planCrop } from '../domain/crop-plan.ts';
import { cropName, joinWindows, pickFreeName } from '../domain/frame-name.ts';
import { announce, discard, placeAfterOriginal } from './duplicate-frames.ts';
import { needCropSource } from './frame-lookup.ts';
import { sidecarText } from './move-pair.ts';

import type { FrameLock } from './frame-lock.ts';
import type { CropBox, FrameBytes, FrameFiles, FrameRepository } from './ports.ts';
import type { EventBus } from '../../events/index.ts';
import type { ProjectRepository, WorkspaceRepository } from '../../projects/index.ts';
import type { Clock, IdGen } from '../../system/index.ts';
import type { CropPlan } from '../domain/crop-plan.ts';
import type { Frame, FramesCropInput } from '@onart/contracts';

/** What `frames.crop` needs. */
export interface CropFrameDeps {
  frames: FrameRepository;
  files: FrameFiles;
  /** The one reader of stored pictures: the picture the rectangle is cut from. */
  bytes: Pick<FrameBytes, 'read'>;
  /** With `workspaces`: tells a frame of the anonymous session, whose pictures are sealed. */
  projects: Pick<ProjectRepository, 'findById'>;
  workspaces: Pick<WorkspaceRepository, 'findById'>;
  ids: IdGen;
  clock: Clock;
  /** Gets `frame.created` for the child, then `frames.reordered`. */
  bus: EventBus;
  /** The frame actions' lock: the crop runs alone, so no other writer takes its place or its name meanwhile. */
  lock: FrameLock;
}

/** Answers `frames.crop`: the child frame. */
export type CropFrame = (input: FramesCropInput) => Promise<Frame>;

/** What a child does not inherit from its source: the job that made the source, the helper model and the upload's facts. */
const NOT_INHERITED: ReadonlySet<string> = new Set(['jobId', 'helper', 'upload']);

/**
 * Refuses a rectangle that is not inside the (scaled) picture: a margin is drawn by a model, which a cut and a resample never do.
 * @throws {AppError} `INVALID_INPUT` with `details.reason: 'outside'` and the picture's size.
 */
const refuseOutside = (plan: CropPlan): void => {
  if (plan.grows) {
    const { width, height } = plan.scaled;
    throw new AppError(
      'INVALID_INPUT',
      `The rectangle is not inside the ${String(width)}×${String(height)} picture`,
      { details: { reason: 'outside', width, height } },
    );
  }
};

/** What the child is made of besides the source's record: the cut's hash and size, where its files go and who made it. */
interface MadeCut {
  readonly sha256: string;
  readonly width: number;
  readonly height: number;
  readonly image: string;
  readonly sidecar: string;
  readonly author: Frame['author'];
}

/**
 * The child's row: the source's whole record (prompt, seed, model, refs, turn, author…) with a new id and key, the cut's size and
 * hash, `mode: 'crop'`, `parentId` the source and the time now. What a job, a helper model or an upload say of the source is not
 * the child's. The marks, the card and the place are the index's and stay behind, so it starts clean.
 */
const rowOf = (deps: CropFrameDeps, source: Frame, made: MadeCut): Frame => {
  const inherited = Object.fromEntries(
    Object.entries(source).filter(([key]) => !NOT_INHERITED.has(key)),
  );
  return FrameSchema.parse({
    ...FrameSidecarSchema.parse({
      ...inherited,
      sidecarVersion: SIDECAR_VERSION,
      id: deps.ids.next('frame'),
      key: made.sha256,
      imageSha256: made.sha256,
      author: made.author,
      mode: CROP_MODE,
      width: made.width,
      height: made.height,
      parentId: source.id,
      warnings: [],
      createdAt: deps.clock.now().toISOString(),
      files: {
        image: pathPairFromWindows(made.image),
        sidecar: pathPairFromWindows(made.sidecar),
      },
      ...(source.origin === 'generated' ? { timings: { queueMs: 0, runMs: 0 } } : {}),
    }),
    status: 'active',
  });
};

/**
 * Cuts the picture to the rectangle, in the pixels it is drawn in (after the plan's scale: a resample first), and checks that exactly
 * those came out.
 * @throws {AppError} `INVALID_INPUT` for a picture the rectangle cannot be cut from; `INTERNAL` when the cut is another size.
 */
const cutOf = async (deps: CropFrameDeps, source: Frame, plan: CropPlan, box: CropBox) => {
  const picture = await deps.bytes.read(source);
  const scaled = plan.resampled ? await deps.files.resampleBytes(picture, plan.scaled) : picture;
  const cut = await deps.files.cropBytes(scaled, box);
  const info = await deps.files.inspectBytes(cut);
  if (info.width !== box.width || info.height !== box.height) {
    throw new AppError('INTERNAL', 'The cut is not the size asked', {
      details: { asked: box, got: { width: info.width, height: info.height } },
    });
  }
  return { bytes: cut, info };
};

/**
 * Builds the made-at-once part of `frames.crop` (a rectangle inside the picture, scaled by `scale` first: a plain resample when it is
 * not 1): an active frame's picture is cut to the rectangle into a new PNG beside the original under
 * the first free `<name>_crop[_vN]`, and the child is a frame of its own (no card shared with the source) right after the source in
 * the project's order. No job, no turn and no queue: it happens in the call. The source is only read. Both files are in place
 * before the row is written; a failure removes the files this call made and rethrows. Then `frame.created` and
 * `frames.reordered` follow. It runs under `deps.lock`; the caller adds the gallery-move guard.
 * @throws {AppError} `NOT_FOUND` for an unknown frame or a picture gone from disk; `INVALID_INPUT` for a frame that is not active or a
 * rectangle that is not inside the picture; `CONFLICT` (`session`) for a frame of the anonymous session, whose pictures are sealed
 * and which has no trash for the undo (an agent's call is answered `NOT_FOUND` as for an unknown frame).
 */
export const makeCropFrame =
  (deps: CropFrameDeps): CropFrame =>
  ({ id, rect, scale, author = 'user' }) =>
    deps.lock(async () => {
      const source = needCropSource(deps, id, author);
      const plan = planCrop(source, rect, scale);
      refuseOutside(plan);
      const cut = await cutOf(deps, source, plan, rect);
      const from = source.files.image.win;
      const folder = win32.dirname(from);
      const name = await pickFreeName(
        cropName(win32.basename(from, win32.extname(from))),
        async (candidate) =>
          deps.frames.baseNameTaken(source.projectId, candidate) ||
          (await deps.files.exists(joinWindows(folder, `${candidate}.png`))) ||
          (await deps.files.exists(joinWindows(folder, `${candidate}.json`))),
      );
      const image = joinWindows(folder, `${name}.png`);
      const sidecar = joinWindows(folder, `${name}.json`);
      const made: string[] = [];
      let inserted: Frame | undefined;
      try {
        await deps.files.writeBytes(image, cut.bytes);
        made.push(image);
        const row = rowOf(deps, source, { ...cut.info, image, sidecar, author });
        await deps.files.writeText(sidecar, sidecarText(row));
        made.push(sidecar);
        deps.frames.insert(row);
        inserted = row;
        placeAfterOriginal(deps.frames, { source, row });
        announce(deps.bus, [row]);
        return deps.frames.findById(row.id) ?? row;
      } catch (error) {
        if (inserted !== undefined) {
          try {
            deps.frames.drop(inserted.id);
          } catch {
            // the row will not go: it stays with its files and the gallery is told of it, as a copy that succeeded
            announce(deps.bus, [inserted]);
            throw error;
          }
        }
        await discard(deps.files, made);
        throw error;
      }
    });
