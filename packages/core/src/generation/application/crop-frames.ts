import {
  AppError,
  CROP_REDRAW_STRENGTH,
  initModeOf,
  isGeneratedFrame,
  maskModeOf,
} from '@onart/contracts';

import { describeModel } from '../domain/model-info.ts';
import { needFrame, planCrop } from '../../frames/index.ts';

import type { CropFrame, FrameRepository, PrepareCropCanvas } from '../../frames/index.ts';
import type { JobId } from '@onart/contracts';
import type { JobRepository } from '../../queue/index.ts';
import type { MoreCaller } from './more-frames.ts';
import type { AdapterRegistry } from './ports.ts';
import type { SubmitGeneration } from './submit-generation.ts';
import type {
  Frame,
  FramesCropInput,
  FramesCropResult,
  GeneratedFrame,
  GenerationRequest,
  ModelId,
  ModelInfo,
  ProjectId,
} from '@onart/contracts';

/** What the parameters panel of a project's workspace holds that a crop may draw with when the frame has no model of its own. */
export interface PanelDraft {
  /** The panel's model; null when none is chosen. */
  readonly model: string | null;
  readonly prompt: string;
  readonly style: string;
}

/** Reads the panel of the workspace a project belongs to; undefined when it keeps none. */
export type PanelOf = (projectId: ProjectId) => Promise<PanelDraft | undefined>;

/** What `makeCropFrames` needs. */
export interface CropFramesDeps {
  frames: Pick<FrameRepository, 'findById'>;
  adapters: Pick<AdapterRegistry, 'get'>;
  /** Where the queued job's resolved size is read from, for the answer. */
  jobs: Pick<JobRepository, 'findRecord'>;
  /** What `frames.crop` refuses first, before a rectangle, a model or a mode is judged: an unknown or inactive frame, one of the session. */
  check: (input: Pick<FramesCropInput, 'id' | 'author'>) => Promise<void>;
  /** `frames.crop` of a rectangle inside the picture: the frame made at once. */
  cut: CropFrame;
  /** The canvas and mask a model draws from. */
  canvas: PrepareCropCanvas;
  /** The one submit: a grow and a redraw are ordinary requests of it. */
  submit: SubmitGeneration;
  /** The panel's model and text, for a frame that has none of its own. Absent: only a frame's own model draws. */
  panel?: PanelOf | undefined;
}

/** Answers `frames.crop`. */
export type CropFrames = (input: FramesCropInput, caller?: MoreCaller) => Promise<FramesCropResult>;

/** The model that draws and the mode it draws in; `own` is the frame when the model is the frame's own. */
interface Drawer {
  readonly model: ModelId;
  readonly mode: string;
  readonly own?: GeneratedFrame | undefined;
}

/** Finds a mode among a model's modes by what it takes. */
type ModeReader = (modes: ModelInfo['modes']) => { readonly name: string } | undefined;

/** The mode `read` finds in `model`, if the studio knows the model and it has one. */
const modeIn = (
  adapters: CropFramesDeps['adapters'],
  model: ModelId,
  read: ModeReader,
): string | undefined => {
  const adapter = adapters.get(model);
  return adapter === undefined ? undefined : read(describeModel(adapter.manifest).modes)?.name;
};

/**
 * The model that draws: the frame's own when it has the mode (a generated frame), else the panel's when it has. Nothing is loaded
 * or chosen by name: the mode is read by what it takes.
 */
const drawerOf = (
  deps: CropFramesDeps,
  source: Frame,
  panel: PanelDraft | undefined,
  read: ModeReader,
): Drawer | undefined => {
  const own = isGeneratedFrame(source) ? source : undefined;
  const ownMode = own === undefined ? undefined : modeIn(deps.adapters, own.model, read);
  if (own !== undefined && ownMode !== undefined) {
    return { model: own.model, mode: ownMode, own };
  }
  const model = panel?.model ?? undefined;
  const mode = model === undefined ? undefined : modeIn(deps.adapters, model, read);
  return model === undefined || mode === undefined ? undefined : { model, mode };
};

/**
 * What a frame's own model keeps of the frame: its profile, negative, transparency, LoRAs, steps, cfg and knobs. Its sampler and
 * scheduler stay the model's own: a pass that edits an area runs the model's recipe, and a name a manifest does not list is refused.
 */
const ownSettings = (frame: GeneratedFrame): Partial<GenerationRequest> => ({
  profile: frame.profile,
  ...(frame.negative === '' ? {} : { negative: frame.negative }),
  ...(frame.transparent ? { transparent: true } : {}),
  ...(frame.loras.length === 0
    ? {}
    : { loras: frame.loras.map(({ name, strength }) => ({ name, strength })) }),
  advanced: {
    steps: frame.steps,
    cfg: frame.cfg,
    ...(frame.params === undefined ? {} : { params: frame.params }),
  },
});

/** The prompt and style a draw is made from: the frame's own, else the panel's. */
const wordsOf = (
  drawer: Drawer,
  panel: PanelDraft | undefined,
): Pick<GenerationRequest, 'prompt' | 'style'> => {
  const from = drawer.own ?? panel;
  const style = from?.style ?? '';
  return { prompt: from?.prompt ?? '', ...(style.trim() === '' ? {} : { style }) };
};

/** What a request that draws a canvas is made of besides the source's own words and settings. */
interface DrawJob {
  readonly source: Frame;
  readonly drawer: Drawer;
  readonly panel: PanelDraft | undefined;
  /** The canvas (`init`), the mask over a margin, the strength and exact size of a redraw. */
  readonly pictures: Pick<GenerationRequest, 'init' | 'mask' | 'strength' | 'aspect'>;
  readonly author: GenerationRequest['author'];
  readonly ifNotLoaded: GenerationRequest['ifNotLoaded'];
}

/**
 * The request that draws a canvas: the frame's own prompt and settings on the frame's own model, else the panel's model and text, in
 * the frame's project and thread, a new random seed (none is given), the canvas as `init` (the exact size, so the frame has it), the
 * mask when a margin grows, `derivedFrom` the source, never a version of it.
 */
const requestOf = ({
  source,
  drawer,
  panel,
  pictures,
  author,
  ifNotLoaded,
}: DrawJob): GenerationRequest => ({
  projectId: source.projectId,
  threadId: source.threadId,
  ...(author === undefined ? {} : { author }),
  model: drawer.model,
  mode: drawer.mode,
  ...wordsOf(drawer, panel),
  ...(drawer.own === undefined ? {} : ownSettings(drawer.own)),
  ...pictures,
  derivedFrom: source.id,
  ...(ifNotLoaded === undefined ? {} : { ifNotLoaded }),
});

/** The refusal of a crop no model can draw: a margin needs a model that edits an area, a redraw one that takes a start image. */
const noDrawer = (grows: boolean, id: Frame['id']): AppError =>
  new AppError(
    'INVALID_INPUT',
    grows
      ? 'No model that edits an area is at hand to draw the margin: pick one that does'
      : 'No model that takes a start image is at hand to redraw the picture: pick one that does',
    { details: { reason: grows ? 'no-area-mode' : 'no-redraw-mode', id } },
  );

/** The answer for a queued job: the new frame's exact size and whether the model draws it scaled down. */
const jobAnswer = (
  deps: Pick<CropFramesDeps, 'jobs'>,
  jobId: JobId | undefined,
): FramesCropResult => {
  const resolved = jobId === undefined ? undefined : deps.jobs.findRecord(jobId)?.resolved;
  if (jobId === undefined || resolved === undefined) {
    throw new AppError('INTERNAL', 'The crop was queued but its job is not found');
  }
  return {
    kind: 'job',
    jobId,
    size: { width: resolved.width, height: resolved.height },
    scaled: resolved.draw?.scaled === true,
  };
};

/**
 * Builds `frames.crop`: a rectangle of a frame's picture (scaled first when asked) as a new frame beside it.
 * - A rectangle inside the picture is cut (and resampled for a scale) at once: `{ kind: 'frame' }`, as `cut` makes it.
 * - A scale past the picture's own pixels with `redraw` and nothing to grow is one img2img job of the model (strength
 *   `CROP_REDRAW_STRENGTH`) over the scaled cut.
 * - A rectangle that passes the picture's edges is one area-edit job over the picture padded to the rectangle's size, the mask on
 *   the margins and a seam into the picture; with a scale the picture is resampled first and `redraw` does not apply.
 *
 * A job answers `{ kind: 'job' }` with the new frame's exact size and whether the model draws it scaled down (it passes the model's
 * limits). The model is the frame's own when it has the mode, else the panel's; with neither the call is refused before anything
 * is made. The new frame's parent is the source (`derivedFrom`), and the source is never changed.
 * @throws {AppError} as `cut`, the frame and session refusals first of all; `INVALID_INPUT` with `details.reason` `no-area-mode` (a margin and no model that edits an area) or
 * `no-redraw-mode` (a redraw and no model that takes a start image); the submit's refusals.
 */
export const makeCropFrames =
  (deps: CropFramesDeps): CropFrames =>
  async (input, caller) => {
    await deps.check(input);
    const source = needFrame(deps.frames, input.id);
    const { grows, pastNative } = planCrop(source, input.rect, input.scale);
    if (!grows && !(input.redraw === true && pastNative)) {
      return { kind: 'frame', frame: await deps.cut(input) };
    }
    const panel = await deps.panel?.(source.projectId);
    const drawer = drawerOf(deps, source, panel, grows ? maskModeOf : initModeOf);
    if (drawer === undefined) {
      throw noDrawer(grows, source.id);
    }
    const canvas = await deps.canvas(input);
    const { init, mask } = canvas;
    const pictures = grows
      ? { init: init.id, ...(mask === undefined ? {} : { mask: mask.id }) }
      : {
          init: init.id,
          strength: CROP_REDRAW_STRENGTH,
          aspect: { width: input.rect.width, height: input.rect.height },
        };
    const { author } = input;
    const ifNotLoaded = caller?.ifNotLoaded;
    const job = { source, drawer, panel, pictures, author, ifNotLoaded };
    const queued = await deps.submit(requestOf(job), caller);
    return jobAnswer(deps, queued.jobIds[0]);
  };
