import { AppError, imageHashes, pathPairFromWindows } from '@onart/contracts';

import { frameBaseName, joinWindows, pickFreeName } from '../domain/frame-name.ts';
import { IMAGE_EXTENSION } from '../domain/upload-name.ts';
import { makeFrameLock } from './frame-lock.ts';
import { storeFrame } from './store-frame.ts';

import type { FrameLock } from './frame-lock.ts';
import type { CropBox, FrameFiles, FrameRepository, ImageInfo } from './ports.ts';
import type { SessionPictures } from './session-pictures.ts';
import type { VersionOf } from './store-frame.ts';
import type { Clock, IdGen } from '../../system/index.ts';
import type {
  Author,
  Frame,
  FrameProvider,
  GeneratedSidecar,
  ImportedSidecar,
  Project,
  ResolvedJob,
  SkipResult,
  Thread,
  TurnId,
} from '@onart/contracts';

/** What `makeSaveFrame` needs. */
export interface SaveFrameDeps {
  frames: FrameRepository;
  files: FrameFiles;
  ids: IdGen;
  clock: Clock;
  /**
   * The anonymous session's sealed files: a frame of a project in the session is filed as one sealed container
   * instead of a PNG and a sidecar. Absent: every frame is filed as a normal one.
   */
  session?: SessionPictures | undefined;
  /**
   * The lock the frame actions run under (`makeFrameActions`'s `lock`): a job that makes a version of a card (`job.cardId`) inserts
   * its frame, and passes the card's main on, under it. Absent: a lock of its own, which serializes with nothing.
   */
  lock?: FrameLock | undefined;
}

/** One finished job on its way to becoming a frame. */
interface SaveFrameBase {
  readonly job: ResolvedJob;
  readonly key: string;
  readonly project: Project;
  readonly thread: Thread;
  readonly turnId: TurnId;
  readonly author: Author;
  /** The model's short name for the file name (`qwen21`). */
  readonly short: string;
  /**
   * The base file name to start from instead of `<topic>_<short>_<profile>_s<seed>` (a post-processed
   * child takes its source's name plus a suffix); a clash still appends `_v2`, `_v3`.
   */
  readonly baseName?: string;
  /** The helper model a post-processed child was made with (its name and content hash): written to the sidecar. */
  readonly helper?: { readonly name: string; readonly sha256: string } | undefined;
  readonly engineVersion: string;
  /** The extra start flags the engine ran with; absent or empty: none (nothing is written). */
  readonly engineFlags?: readonly string[] | undefined;
  /** The steps the engine ran when the rest were skipped, of the steps its pass had; both are written to the sidecar, only together. */
  readonly skipped?: SkipResult | undefined;
  /** The seed a remote engine reports it drew with: the frame's seed when given, else the job's. */
  readonly seed?: number | undefined;
  /** The provider's server that drew the frame and the id it gave the call: written to the sidecar; absent for a local frame. */
  readonly provider?: FrameProvider | undefined;
  /** Warnings from resolution; a size mismatch found here is added. */
  readonly warnings: readonly string[];
  readonly timings: { readonly queueMs: number; readonly runMs: number };
  /**
   * `imported` for a child of an imported picture: the sidecar then carries no generation fields
   * (`mode` = the procedure, `parentId` = the source, `jobId`), because there are none to inherit.
   */
  readonly origin?: 'imported';
}

/**
 * Where the picture comes from: the PNG the engine wrote in its own output folder (a normal job), or the bytes it returned
 * from its memory (a job of the anonymous session). Exactly one, and neither is filed in the other's way.
 */
type SaveFramePicture =
  | { readonly outputPath: string; readonly bytes?: undefined }
  | { readonly bytes: Uint8Array; readonly outputPath?: undefined };

type SaveFrameInput = SaveFrameBase & SaveFramePicture;

/** Turns a finished job's engine output into a frame in the project. */
export type SaveFrame = (input: SaveFrameInput) => Promise<Frame>;

const SIZE_FORMAT = (width: number, height: number): string => `${String(width)}×${String(height)}`;

/** The warning when the file's real pixels differ from the size the job resolved to. */
const sizeWarnings = (job: ResolvedJob, real: { width: number; height: number }): string[] =>
  real.width === job.width && real.height === job.height
    ? []
    : [
        `The engine wrote ${SIZE_FORMAT(real.width, real.height)}, but the job resolved to ${SIZE_FORMAT(job.width, job.height)}; the frame records the real size`,
      ];

/**
 * The cut that turns the engine's drawn box into the frame, when the picture measures the job's draw box: the frame's place in
 * it, at the frame's exact size. Nothing else is cut: a picture of the frame's own size is filed as it is (a `scaled` box is
 * scaled back by the adapter), and any other size is filed with the size warning.
 */
const cropOf = (job: ResolvedJob, real: { width: number; height: number }): CropBox | undefined => {
  const { draw } = job;
  if (
    draw === undefined ||
    draw.scaled === true ||
    real.width !== draw.width ||
    real.height !== draw.height
  ) {
    return undefined;
  }
  return { left: draw.left, top: draw.top, width: job.width, height: job.height };
};

/** Where the frame's files ended up and what reading the PNG told. */
interface Placed {
  readonly image: string;
  readonly sidecar: string;
  readonly info: Pick<ImageInfo, 'sha256' | 'width' | 'height' | 'ground'>;
}

/** The engine wrote something that is not a readable image. */
const unreadable = (error: unknown): AppError =>
  new AppError('ENGINE_FAILED', 'The engine wrote a file that is not a readable image', {
    details: { kind: 'other' },
    cause: error,
  });

/** What every sidecar of a saved engine output has, whatever its origin. */
const commonBody = (
  input: SaveFrameInput,
  placed: Placed,
  extra: { id: Frame['id']; createdAt: string },
) => {
  const { job, project, thread } = input;
  return {
    id: extra.id,
    key: input.key,
    imageSha256: placed.info.sha256,
    projectId: project.id,
    threadId: thread.id,
    turnId: input.turnId,
    author: input.author,
    mode: job.mode,
    width: placed.info.width,
    height: placed.info.height,
    transparent: job.transparent,
    ground: placed.info.ground,
    parentId: job.parentId ?? null,
    ...(input.helper === undefined ? {} : { helper: input.helper }),
    warnings: [...input.warnings, ...sizeWarnings(job, placed.info)],
    createdAt: extra.createdAt,
    files: {
      image: pathPairFromWindows(placed.image),
      sidecar: pathPairFromWindows(placed.sidecar),
    },
  };
};

/** The `engineFlags` key of a sidecar, there only when the engine ran with extra flags. */
const engineFlagsPart = (flags: readonly string[] | undefined): { engineFlags?: string[] } =>
  flags === undefined || flags.length === 0 ? {} : { engineFlags: [...flags] };

/** The `stepsDone` and `stepsTotal` keys of a sidecar, there only when the engine skipped the rest of the steps. */
const stepsDonePart = (skipped: SkipResult | undefined): Partial<SkipResult> => skipped ?? {};

/** The job's optional labels, each there only when the job has one: the style, the topic of the name and the frame it repeats on another model. */
const labelsOf = (job: ResolvedJob): Pick<GeneratedSidecar, 'style' | 'topic' | 'of'> => ({
  ...(job.style === undefined ? {} : { style: job.style }),
  ...(job.topic === undefined ? {} : { topic: job.topic }),
  ...(job.of === undefined ? {} : { of: job.of }),
});

/** The sidecar's content: the job's resolved parameters plus identity, files and timings. */
const sidecarBody = (
  input: SaveFrameInput,
  placed: Placed,
  extra: { id: Frame['id']; createdAt: string },
): Omit<GeneratedSidecar, 'sidecarVersion'> | Omit<ImportedSidecar, 'sidecarVersion'> => {
  const { job } = input;
  const common = commonBody(input, placed, extra);
  const images = imageHashes(job.images);
  if (input.origin === 'imported') {
    return { ...common, origin: 'imported', jobId: job.jobId };
  }
  return {
    ...common,
    origin: 'generated',
    jobId: job.jobId,
    model: job.model,
    adapterVersion: job.adapterVersion,
    engineVersion: input.engineVersion,
    ...engineFlagsPart(input.engineFlags),
    profile: job.profile,
    prompt: job.prompt,
    promptResolved: job.promptResolved,
    negative: job.negative,
    ...labelsOf(job),
    seed: input.seed ?? job.seed,
    steps: job.steps,
    ...stepsDonePart(input.skipped),
    cfg: job.cfg,
    ...(job.sampler === undefined ? {} : { sampler: job.sampler }),
    ...(job.scheduler === undefined ? {} : { scheduler: job.scheduler }),
    ...(job.params === undefined ? {} : { params: job.params }),
    ...(job.strength === undefined ? {} : { strength: job.strength }),
    refs: job.refs.map((ref) => ref.sha256),
    ...(job.init === undefined ? {} : { init: job.init.sha256 }),
    ...(job.mask === undefined ? {} : { mask: job.mask.sha256 }),
    ...(images === undefined ? {} : { images }),
    loras: job.loras,
    ...(job.files === undefined ? {} : { modelFiles: job.files }),
    timings: input.timings,
    ...(input.provider === undefined ? {} : { provider: input.provider }),
  };
};

/**
 * Files a frame of the anonymous session: the bytes the engine returned are measured and written with the sidecar's
 * document as one sealed container named by the frame's id. The row names the container as both image and sidecar.
 * @throws {AppError} `ENGINE_FAILED` for an engine that wrote the picture to its folder instead (its forget step removes the file).
 */
const saveSealed = async (
  { frames, files, ids, clock }: SaveFrameDeps,
  session: SessionPictures,
  input: SaveFrameInput,
  version: VersionOf | undefined,
): Promise<Frame> => {
  if (input.bytes === undefined) {
    throw new AppError('ENGINE_FAILED', 'The engine did not return the session picture in memory', {
      details: { kind: 'other' },
    });
  }
  const id = ids.next('frame');
  const drawn: ImageInfo = await files.inspectBytes(input.bytes).catch((error: unknown) => {
    throw unreadable(error);
  });
  const box = cropOf(input.job, drawn);
  const image = box === undefined ? input.bytes : await files.cropBytes(input.bytes, box);
  const info = box === undefined ? drawn : await files.inspectBytes(image);
  const container = joinWindows(
    input.project.outputRoot.win,
    `${id}.${IMAGE_EXTENSION[info.format]}`,
  );
  const body = sidecarBody(
    input,
    { image: container, sidecar: container, info },
    { id, createdAt: clock.now().toISOString() },
  );
  return storeFrame({ frames, files }, container, body, { sealed: { session, image }, version });
};

/**
 * Builds the use case that files an engine output: picks the human name
 * `<root>\<topic>_<model>_<profile>_s<seed>.png` straight in the project's output root, with no
 * conversation folder (frames saved earlier keep their `<root>\<thread>\` paths).
 * A name is unique per project (`_v2`, `_v3` on a clash, never an overwrite). Measures the PNG, moves it there, writes the sidecar JSON next to it (it records the real size, and a
 * mismatch with the resolved size is a warning) and indexes the frame as `active`; a failure after the move puts the PNG back
 * and removes the sidecar.

 * A frame of the anonymous session (`deps.session` tells it by its project) is filed by `saveSealed` instead.
 * @throws {AppError} `ENGINE_FAILED` when the engine's file is not a readable PNG; `INTERNAL` for a picture in memory bound for
 * a normal project: such bytes are the session's, and no plain file of them is ever written.
 */
export const makeSaveFrame = ({
  frames,
  files,
  ids,
  clock,
  session,
  lock = makeFrameLock(),
}: SaveFrameDeps): SaveFrame => {
  const versionOf = (job: ResolvedJob): VersionOf | undefined =>
    job.cardId === undefined
      ? undefined
      : { cardId: job.cardId, lock, ...(job.batch === true ? { batch: true as const } : {}) };
  return async (input) => {
    const version = versionOf(input.job);
    if (session?.isSession(input.project) === true) {
      return saveSealed({ frames, files, ids, clock }, session, input, version);
    }
    if (input.outputPath === undefined) {
      throw new AppError('INTERNAL', 'A picture in memory is filed only in the anonymous session');
    }
    const { job, project, thread } = input;
    const dir = project.outputRoot.win;
    const base =
      input.baseName ??
      frameBaseName(job.topic ?? thread.slug, input.short, job.profile, input.seed ?? job.seed);
    const name = await pickFreeName(
      base,
      async (candidate) =>
        frames.baseNameTaken(project.id, candidate) ||
        (await files.exists(joinWindows(dir, `${candidate}.png`))) ||
        (await files.exists(joinWindows(dir, `${candidate}.json`))),
    );
    const image = joinWindows(dir, `${name}.png`);
    const sidecar = joinWindows(dir, `${name}.json`);
    const { outputPath } = input;
    // read before it moves: an unreadable picture leaves the engine's file where it is, for its forget step
    const drawn = await files.inspect(outputPath).catch((error: unknown) => {
      throw unreadable(error);
    });
    const box = cropOf(job, drawn);
    if (box === undefined) {
      await files.moveIn(outputPath, image);
    } else {
      await files.cropIn(outputPath, image, box);
    }
    const written: string[] = [];
    const writeSidecar: FrameFiles['writeText'] = async (path, text) => {
      await files.writeText(path, text);
      written.push(path);
    };
    try {
      // the cut is read inside the filing: a cut that cannot be read goes back where the engine's file was
      const info = box === undefined ? drawn : await files.inspect(image);
      const body = sidecarBody(
        input,
        { image, sidecar, info },
        { id: ids.next('frame'), createdAt: clock.now().toISOString() },
      );
      const writing = { frames, files: { ...files, writeText: writeSidecar } };
      return await storeFrame(writing, sidecar, body, { version });
    } catch (error) {
      // best effort: the caller's error is what the job reports, and a file that will not go back is still in one place. A
      // sidecar that refused to be written may be another's: only the one this call wrote goes
      await files.moveIn(image, outputPath).catch(() => undefined);
      for (const path of written) {
        await files.remove(path).catch(() => undefined);
      }
      throw error;
    }
  };
};
