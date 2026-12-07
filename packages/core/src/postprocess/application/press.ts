import { AppError, DOOR_REFUSAL, heldKindOf, isUpscaleKind, parseHelperId } from '@onart/contracts';

import { childBaseName, helperFilesOf, postProcessKey, upscaleSuffix } from '../../frames/index.ts';
import { kindOfTarget, takesDegrid } from '../../helper-hub/index.ts';
import { conflictRefusal } from '../../system/index.ts';
import { planPostProcess, procedureVersion } from '../domain/procedures.ts';

import type { ChooseHelper, HelperChoice } from './ports.ts';
import type {
  DegridMode,
  Frame,
  HelperKind,
  PostProcessKind,
  PostProcessRequest,
  PostProcessWork,
} from '@onart/contracts';

/** The runner of an upscale with no helper chosen (the studio's own model, which degrids). */
const DEFAULT_UPSCALE_RUNNER = 'upscale';

/** What `pressOf` reads of the studio: the helper model of a press and the degrid setting. */
export interface PressDeps {
  chooseHelper?: ChooseHelper | undefined;
  degrid?: (() => DegridMode) | undefined;
  /** The procedure runs on an engine that loads weights: with no helper model of its kind installed the press is refused (`no-helper`). An engine that loads none (the stub) has no model to miss. */
  loadsWeights?: boolean | undefined;
}

/** What a press adds to the procedure and source image the job carries: the helper model, whether it degrids, the child's name suffix. */
export interface Pressed {
  readonly choice: HelperChoice | undefined;
  readonly degrid: boolean;
  readonly suffix: string | undefined;
}

/** The procedure, source image and helper model the job carries (stored with its row). */
export const workOf = (
  frame: Frame,
  kind: PostProcessKind,
  { choice, degrid, suffix }: Pressed,
): PostProcessWork => ({
  kind,
  source: {
    ref: frame.id,
    sha256: frame.imageSha256,
    path: frame.files.image.win,
    width: frame.width,
    height: frame.height,
  },
  baseName: childBaseName(frame.files.image.win, kind, suffix),
  ...(frame.origin === 'imported' ? { plain: true as const } : {}),
  ...(choice === undefined ? {} : { helper: choice.helper }),
  ...(degrid ? {} : { degrid: false as const }),
});

/**
 * Refuses a request whose extras do not fit its procedure: an `upscale` needs its size and the other kinds take none; a `helper` is
 * a row of the kind the procedure runs (an upscaler, a cut-out, a restorer); `degrid` belongs to an upscale.
 * @throws {AppError} `INVALID_INPUT`.
 */
export const checkRequest = (request: PostProcessRequest): void => {
  const refuse = (message: string): never => {
    throw new AppError('INVALID_INPUT', message, { details: { kind: request.kind } });
  };
  if ((request.kind === 'upscale') !== (request.upscale !== undefined)) {
    refuse(
      request.kind === 'upscale'
        ? 'An upscale needs a size: a scale or a long side'
        : `${request.kind} takes no size`,
    );
  }
  if (request.degrid !== undefined && !isUpscaleKind(request.kind)) {
    refuse(`${request.kind} has no degrid`);
  }
  if (request.helper !== undefined) {
    const wanted = helperKindOf(request.kind);
    if (wanted === undefined || parseHelperId(request.helper).kind !== wanted) {
      refuse(`${request.helper} is no helper model for ${request.kind}`);
    }
  }
};

/** The helper kind a procedure runs (the kind whose pick is its model: an upscaler, a cut-out, a restorer); none for a local pixel step. */
const helperKindOf = (kind: PostProcessKind): HelperKind | undefined =>
  kindOfTarget(heldKindOf(kind));

/**
 * Whether an upscale degrids: «Завжди» and «Ніколи» say so; «Авто» is on for a generated frame (a latent model's
 * grid, as always) and off for an imported picture, which has none.
 */
const degridsOf = (frame: Frame, mode: DegridMode): boolean =>
  mode === 'on' || (mode === 'auto' && frame.origin === 'generated');

/**
 * The frame key of a press: the procedure, its version, the engine and the source, and only what departs from what the key has
 * always meant — a helper that is not the kind's default, a size other than the 2048 plan, no degrid — so a press with today's
 * defaults keeps today's key and the old child answers.
 */
export const keyOf = (
  frame: Frame,
  request: PostProcessRequest,
  press: Pressed & { engineLock: string; target: { width: number; height: number } },
): string => {
  const plan2048 = planPostProcess('upscale-2048', frame);
  const sameAs2048 =
    plan2048.kind === 'ok' &&
    plan2048.target.width === press.target.width &&
    plan2048.target.height === press.target.height;
  return postProcessKey({
    kind: request.kind,
    version: procedureVersion(request.kind),
    engineLock: press.engineLock,
    sourceSha256: frame.imageSha256,
    helper:
      press.choice === undefined || press.choice.byDefault ? undefined : press.choice.helper.sha256,
    helperFiles: helperFilesOf(press.choice?.helper),
    target: request.kind === 'upscale' && !sameAs2048 ? press.target : undefined,
    degrid: press.degrid ? undefined : false,
  });
};

/**
 * The helper model of the press. A studio that chooses helpers (`chooseHelper`) and has none installed for the kind refuses: no model
 * is ever slipped in or fetched for a press. An engine that loads no weights (the stub) has no model to miss.
 * @throws {AppError} `CONFLICT` with `details { reason: 'no-helper', kind }`.
 */
const helperOf = async (
  deps: PressDeps,
  kind: HelperKind,
  request: PostProcessRequest,
): Promise<HelperChoice | undefined> => {
  if (deps.chooseHelper === undefined) {
    return undefined;
  }
  const choice = await deps.chooseHelper(kind, request.helper);
  if (choice === undefined && deps.loadsWeights === true) {
    throw conflictRefusal(DOOR_REFUSAL.noHelper, `No ${kind} model is installed`, { kind });
  }
  return choice;
};

/**
 * What a press adds to the job: the helper model (`chooseHelper`, for the kind the procedure runs), whether it degrids (the call's
 * word, else the setting's, else «Авто») and the child's name suffix.
 */
export const pressOf = async (
  deps: PressDeps,
  frame: Frame,
  request: PostProcessRequest,
  target: { width: number; height: number },
): Promise<Pressed> => {
  const helperKind = helperKindOf(request.kind);
  const choice = helperKind === undefined ? undefined : await helperOf(deps, helperKind, request);
  // a runner without the degrid step has nothing to turn off: it reads as on, so the key never splits one picture in two
  const takes = takesDegrid(choice?.helper.runner ?? DEFAULT_UPSCALE_RUNNER);
  return {
    choice,
    degrid:
      !isUpscaleKind(request.kind) ||
      !takes ||
      degridsOf(frame, request.degrid ?? deps.degrid?.() ?? 'auto'),
    suffix: request.kind === 'upscale' ? upscaleSuffix(request.upscale, target) : undefined,
  };
};
