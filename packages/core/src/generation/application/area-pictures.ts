import { pathPairFromWindows } from '@onart/contracts';

import { needFrame } from '../../frames/index.ts';

import type { FrameRepository } from '../../frames/index.ts';
import type { EngineOutputFile } from '../../engines/index.ts';
import type {
  AreaPicture,
  DetailBox,
  FrameAreas,
  FrameId,
  FramesAreasInput,
  JobId,
} from '@onart/contracts';

/** How long a development studio keeps the pictures of a frame's area passes (days). */
export const AREA_PICTURES_DAYS = 7;

/** A detail area's box as the store keeps it: the grown box and the painted area's own bounds, without the area's text. */
export type AreaBox = Omit<DetailBox, 'prompt'>;

/** One picture of a pass, as the run hands it to the store: its place in the job and the engine's temporary file. */
export interface AreaPictureFile extends Omit<AreaPicture, 'node'> {
  /** The detail area's box; absent for the edit and the remove pass. */
  readonly box?: AreaBox | undefined;
  /** The file the engine wrote (Windows absolute path); the store copies it. */
  readonly from: string;
}

/** One picture the store keeps: where it lies now. */
export interface KeptAreaPicture extends Omit<AreaPictureFile, 'from'> {
  /** The kept file (Windows absolute path). */
  readonly path: string;
}

/** What the store kept for a frame: the job that made it and the pictures in the order the passes drew them. */
export interface KeptAreaPictures {
  readonly jobId?: JobId | undefined;
  readonly pictures: readonly KeptAreaPicture[];
}

/**
 * The store of the area pictures (a development studio only): what each area pass of a run drew, kept apart under the frame's id for a
 * week ({@link AREA_PICTURES_DAYS}). A studio without it asks no pictures of its graphs.
 */
export interface AreaPictures {
  /** Keeps `pictures` as the frame's (replacing what an earlier run of it kept), then sweeps what is older than the week. */
  keep(frameId: FrameId, jobId: JobId, pictures: readonly AreaPictureFile[]): Promise<void>;
  /** What was kept for the frame, in order; none kept, an empty list. */
  list(frameId: FrameId): Promise<KeptAreaPictures>;
}

/** `box` without its text: the store keeps only where the area lay. */
const boxOf = ({ x, y, width, height, bounds }: DetailBox): AreaBox =>
  bounds === undefined ? { x, y, width, height } : { x, y, width, height, bounds };

/**
 * The pictures of a finished run to keep: each entry of the graph's list whose preview node the engine reported a temporary file for
 * (`temp`), with the box of a detail area from the job. An entry the engine reported nothing for is left out.
 */
export const areaPictureFiles = (
  pictures: readonly AreaPicture[],
  outputs: readonly EngineOutputFile[],
  boxes: readonly DetailBox[] | undefined,
): AreaPictureFile[] =>
  pictures.flatMap(({ node, pass, area, role }) => {
    const file = outputs.find((output) => output.folder === 'temp' && output.node === node);
    if (file === undefined) {
      return [];
    }
    const box = area === undefined ? undefined : boxes?.[area - 1];
    return [{ pass, area, role, box: box && boxOf(box), from: file.path }];
  });

/** The use case behind `frames.areas`. */
export type ListAreaPictures = (input: FramesAreasInput) => Promise<FrameAreas>;

/**
 * Builds `frames.areas`: the pictures kept of the frame's run, each with its path in both forms.
 * @throws {AppError} `NOT_FOUND` for an unknown frame.
 */
export const makeListAreaPictures =
  (deps: {
    frames: Pick<FrameRepository, 'findById'>;
    store: Pick<AreaPictures, 'list'>;
  }): ListAreaPictures =>
  async ({ frameId }) => {
    needFrame(deps.frames, frameId);
    const kept = await deps.store.list(frameId);
    return {
      frameId,
      ...(kept.jobId === undefined ? {} : { jobId: kept.jobId }),
      pictures: kept.pictures.map(({ path, ...picture }) => ({
        ...picture,
        path: pathPairFromWindows(path),
      })),
    };
  };
