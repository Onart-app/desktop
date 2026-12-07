import {
  AppError,
  DEFAULT_PROFILE_NAME,
  editsFromBase,
  knobDepartures,
  knobsRefused,
  knobsTaken,
  modeInputs,
} from '@onart/contracts';

import { assertBoxesFit, layoutCaption } from './layout-caption.ts';
import { describeMode } from './model-info.ts';
import { resolveSize } from './output-size.ts';

import type { ResolvedSize } from './output-size.ts';
import type {
  GenerationRequest,
  JobId,
  Manifest,
  ManifestProfile,
  ModeInputs,
  ResolvedDetail,
  ResolvedFeather,
  ResolvedRemove,
  ResolvedImage,
  ResolvedJob,
  ResolvedFiles,
  ResolvedLora,
} from '@onart/contracts';

/**
 * The profile and mode a request names (the default profile when it names none), as the manifest declares them.
 * @throws {AppError} `INVALID_INPUT` when the manifest has no such profile or mode.
 */
const lookupProfileAndMode = (
  manifest: Manifest,
  request: Pick<GenerationRequest, 'profile' | 'mode'>,
): { profileName: string; profile: ManifestProfile; mode: ModeInputs } => {
  const profileName = request.profile ?? DEFAULT_PROFILE_NAME;
  const profile = manifest.profiles[profileName];
  const modeSpec = manifest.modes[request.mode];
  if (profile === undefined) {
    throw new AppError('INVALID_INPUT', `${manifest.label} has no profile ${profileName}`);
  }
  if (modeSpec === undefined) {
    throw new AppError('INVALID_INPUT', `${manifest.label} has no mode ${request.mode}`);
  }
  return { profileName, profile, mode: modeInputs(modeSpec) };
};

/**
 * The output size of a request against its manifest and images: {@link resolveSize} with the profile and mode looked up.
 * `resolveRequest` and the `generate.size` read both call it, so the preview cannot differ from the job.
 * @throws {AppError} `INVALID_INPUT` when the manifest has no such profile or mode.
 */
export const resolveRequestSize = (
  manifest: Manifest,
  request: Pick<GenerationRequest, 'profile' | 'mode' | 'aspect' | 'size' | 'detail'>,
  images: Pick<ResolveInput['images'], 'refs' | 'init'>,
): ResolvedSize => {
  const { profile, mode } = lookupProfileAndMode(manifest, request);
  return resolveSize({
    aspect: request.aspect,
    // detail areas are cut from the init image's own pixels: the frame keeps its size, whatever the mode would draw
    mode: request.detail === undefined ? mode : { ...mode, size: 'init' },
    profile,
    limits: manifest.limits,
    first: images.refs[0],
    init: images.init,
    size: request.size,
    maxLongSide: Math.max(...Object.values(manifest.profiles).map(({ longSide }) => longSide)),
  });
};

/** What the resolver needs besides the request and the manifest. */
export interface ResolveInput {
  readonly request: GenerationRequest;
  readonly manifest: Manifest;
  /** Manifest version plus the engine lock: `1.0.0+lock.26236627`. */
  readonly adapterVersion: string;
  readonly images: {
    readonly refs: readonly ResolvedImage[];
    readonly init?: ResolvedImage | undefined;
    readonly mask?: ResolvedImage | undefined;
    /** The pictures of the mode's named inputs, by name (`GenerationRequest.images`, resolved). */
    readonly named?: Readonly<Record<string, readonly ResolvedImage[]>> | undefined;
  };
  readonly loras: readonly ResolvedLora[];
  /**
   * The model files the job loads (`resolveModelFiles`): the chosen variant and sha256 per role; absent for
   * a manifest without `sources`. Copied into every job, so the frame key hashes them and a queued job keeps them.
   */
  readonly files?: ResolvedFiles | undefined;
  /** The detail pass of a request with `detail`: its strength and the box of each area the mask's green channel holds. */
  readonly detail?: ResolvedDetail | undefined;
  /** The remove pass of a request with `remove`: its text and whether edit areas follow it. */
  readonly remove?: ResolvedRemove | undefined;
  /** The feather of the edit and remove passes where their smallest area is small (`areaPassesOf`). */
  readonly feather?: ResolvedFeather | undefined;
}

/** A request settled for every seed: its warnings and the job of each seed. */
export interface RequestResolution {
  /** Anything the model cannot do as asked; shown to the author and kept in sidecars. */
  readonly warnings: readonly string[];
  /** The resolved job of one seed under the given job id. */
  job(seed: number, jobId: JobId): ResolvedJob;
}

interface Sampling {
  readonly steps: number;
  readonly cfg: number;
  readonly sampler: string | undefined;
  readonly scheduler: string | undefined;
}

/** The first value that is set: the chain advanced → profile → manifest defaults. */
const firstSet = <T>(...values: (T | undefined)[]): T | undefined =>
  values.find((value) => value !== undefined);

/** Steps, cfg, sampler and scheduler: advanced → profile → manifest defaults. */
const sampling = (
  request: GenerationRequest,
  manifest: Manifest,
  profileName: string,
): Sampling => {
  const profile = manifest.profiles[profileName];
  const { advanced } = request;
  const { defaults } = manifest;
  return {
    steps: firstSet(advanced?.steps, profile?.steps) ?? defaults.steps,
    cfg: firstSet(advanced?.cfg, profile?.cfg) ?? defaults.cfg,
    sampler: firstSet(advanced?.sampler, profile?.sampler, defaults.sampler),
    scheduler: firstSet(advanced?.scheduler, profile?.scheduler, defaults.scheduler),
  };
};

/**
 * The pictures a job reads: the refs, an init and a mask when there are some, and the named inputs that hold a picture (`images`, absent
 * when none does, so a job made before named inputs is unchanged).
 */
const jobPictures = (
  images: ResolveInput['images'],
): Pick<ResolvedJob, 'refs' | 'init' | 'mask' | 'images'> => {
  const held = Object.entries(images.named ?? {}).filter(([, list]) => list.length > 0);
  return {
    refs: [...images.refs],
    ...(images.init === undefined ? {} : { init: images.init }),
    ...(images.mask === undefined ? {} : { mask: images.mask }),
    ...(held.length === 0
      ? {}
      : { images: Object.fromEntries(held.map(([name, list]) => [name, [...list]])) }),
  };
};

/**
 * The model's own knobs the job keeps: the request's `advanced.params` over the user's `defaults.params`, and only what
 * departs from the knob's own default, so a knob set to the graph's value is the job it was before knobs. `undefined` when none departs.
 * A value the model does not take is left out ({@link knobWarnings}).
 */
const knobsOf = (request: GenerationRequest, manifest: Manifest): ResolvedJob['params'] =>
  knobDepartures(manifest.knobs, {
    ...manifest.defaults.params,
    ...knobsTaken(manifest.knobs, request.advanced?.params),
  });

/** One line per knob of the request the model does not take: a stored request made for another graph runs without it, like a bent size. */
const knobWarnings = (request: GenerationRequest, manifest: Manifest): string[] =>
  knobsRefused(manifest.knobs, request.advanced?.params).map(
    (name) => `The knob ${name} was left out: ${manifest.label} does not take this value`,
  );

/**
 * Whether the job's only passes are detail areas: a mode with no area edit, or a mask that holds no area for it (`detail.alone`). It
 * samples crops of the frame itself, so it has no box to draw the frame in and no whole-frame strength.
 */
const detailOnly = (detail: ResolvedDetail | undefined, mode: ModeInputs): boolean =>
  detail !== undefined && (!mode.mask || detail.alone === true);

/**
 * The job's box and detail pass: the box the engine draws the frame in, except for a job of detail areas alone, and the detail pass
 * when the request has one.
 */
const drawAndDetail = (
  size: ResolvedSize,
  detail: ResolvedDetail | undefined,
  mode: ModeInputs,
): Pick<ResolvedJob, 'draw' | 'detail'> => ({
  ...(size.draw === undefined || detailOnly(detail, mode) ? {} : { draw: size.draw }),
  ...(detail === undefined ? {} : { detail }),
});

/** The job's `params` field, present only when a knob departs. */
const paramsField = (params: ResolvedJob['params']): Pick<ResolvedJob, 'params'> =>
  params === undefined ? {} : { params };

/** True when the request carries a negative prompt that says something. */
const asksNegative = (request: GenerationRequest): boolean =>
  request.negative !== undefined && request.negative.trim() !== '';

/** What a negative prompt does at a cfg of 1 or below: nothing at exactly 1 (the engine skips that pass), the prompt's place below it. */
const lowCfgWarning = (cfg: number): string =>
  cfg === 1
    ? 'The negative prompt has no effect at cfg 1; raise cfg above 1 to use it'
    : 'Below cfg 1 the negative prompt takes over from the prompt (at cfg 0 the image is drawn from the negative prompt); raise cfg above 1 to use it as a negative';

/**
 * The negative prompt and the cfg that goes with it: the request's negative (blank means none), else the
 * adapter's default when the request has none; dropped (with a warning) on a model without one; on a model whose
 * negative needs cfg > 1 it raises cfg to `cfgWithNegative` unless `advanced.cfg` is set.
 */
const withNegative = (
  input: ResolveInput,
  base: Sampling,
  warnings: string[],
): { negative: string; cfg: number } => {
  const { request, manifest } = input;
  if (manifest.features.negative === false) {
    if (asksNegative(request)) {
      warnings.push(`${manifest.label} has no negative prompt: it is ignored`);
    }
    return { negative: '', cfg: base.cfg };
  }
  // absent: the model's own negative; present and blank: none (the user emptied the field)
  const negative =
    request.negative === undefined
      ? (manifest.defaults.negative ?? '')
      : asksNegative(request)
        ? request.negative
        : '';
  const needsRaise = manifest.features.negative === 'cfg>1' && negative !== '' && base.cfg <= 1;
  if (!needsRaise) {
    return { negative, cfg: base.cfg };
  }
  const raised = manifest.defaults.cfgWithNegative;
  if (request.advanced?.cfg !== undefined || raised === undefined) {
    warnings.push(lowCfgWarning(base.cfg));
    return { negative, cfg: base.cfg };
  }
  warnings.push(
    `cfg was raised from ${String(base.cfg)} to ${String(raised)}: the model ignores a negative prompt at cfg 1`,
  );
  return { negative, cfg: raised };
};

/** The request's style paragraph, trimmed; undefined when it carries none (absent or blank). */
const styleOf = (request: GenerationRequest): string | undefined => {
  const style = request.style?.trim();
  return style === undefined || style === '' ? undefined : style;
};

/** The prompt with its style paragraph after it: the subject, a blank line, the style. Without a style, the prompt. */
const styledPrompt = (prompt: string, style: string | undefined): string =>
  style === undefined ? prompt : `${prompt}\n\n${style}`;

/** Transparency: the dialect's sentence around the styled prompt, or a warning when impossible. */
const withTransparency = (
  input: ResolveInput,
  styled: string,
  warnings: string[],
): { transparent: boolean; promptResolved: string } => {
  const { request, manifest } = input;
  if (request.transparent !== true) {
    return { transparent: false, promptResolved: styled };
  }
  if (manifest.features.transparent === false) {
    warnings.push(`${manifest.label} cannot make transparent images: transparency is ignored`);
    return { transparent: false, promptResolved: styled };
  }
  const dialect = manifest.dialect?.transparent;
  return {
    transparent: true,
    promptResolved: `${dialect?.prefix ?? ''}${styled}${dialect?.suffix ?? ''}`,
  };
};

/**
 * What the model reads and the job keeps of the request's layout boxes: with boxes the text input takes the layout caption (the
 * prompt is its description of the whole frame) and the job holds the boxes; without, the prompt and nothing else.
 */
const withBoxes = (
  prompt: string,
  boxes: GenerationRequest['boxes'],
  size: Pick<ResolvedSize, 'width' | 'height'>,
): Pick<ResolvedJob, 'promptResolved' | 'boxes'> =>
  boxes === undefined
    ? { promptResolved: prompt }
    : { promptResolved: layoutCaption(prompt, boxes, size), boxes };

/**
 * The frame this one grows from, its «База»: the init image, else the first ref when the mode edits from a base
 * (`editsFromBase`, read from its inputs), when it is a frame; an init that is an asset made from a frame's picture has the request's
 * `derivedFrom` for its base. A reference is not a base: a `ref` generation has no parent.
 */
const parentOf = (
  images: ResolveInput['images'],
  manifest: Manifest,
  request: Pick<GenerationRequest, 'mode' | 'derivedFrom'>,
): ResolvedJob['parentId'] => {
  const { mode } = request;
  const spec = manifest.modes[mode];
  const edits = spec !== undefined && editsFromBase(describeMode(manifest, mode, spec));
  const source = images.init ?? (edits ? images.refs[0] : undefined);
  if (source?.ref.startsWith('frm_') === true) {
    return source.ref as `frm_${string}`;
  }
  return images.init === undefined ? undefined : request.derivedFrom;
};

/**
 * A mask is tied to the pixels of its base: one of another size is refused, never scaled silently.
 * @throws {AppError} `INVALID_INPUT` with `details.reason` `mask-size`.
 */
const assertMaskFits = ({ init, mask }: ResolveInput['images']): void => {
  if (init === undefined || mask === undefined) {
    return;
  }
  if (init.width !== mask.width || init.height !== mask.height) {
    throw new AppError(
      'INVALID_INPUT',
      `The mask is ${String(mask.width)}×${String(mask.height)} but its base is ${String(init.width)}×${String(init.height)}: a mask must have the base's exact size`,
      {
        details: {
          reason: 'mask-size',
          mask: { width: mask.width, height: mask.height },
          base: { width: init.width, height: init.height },
        },
      },
    );
  }
};

/**
 * Settles a request against its adapter's manifest: profile, size, steps,
 * cfg, sampler, scheduler, the model's knobs, negative, strength, transparency (adapter defaults → profile →
 * `advanced` → size and limits → dialect). Pure. It assumes `validateRequest` accepted
 * the request. The style paragraph follows the prompt, before the dialect; `prompt` stays the subject.
 * @throws {AppError} `INVALID_INPUT` when the request's profile or mode is not in the manifest, or (`details.reason`
 * `mask-size`) when the mask's size is not the init image's.
 */
export const resolveRequest = (input: ResolveInput): RequestResolution => {
  const { request, manifest, images } = input;
  const { profileName, mode } = lookupProfileAndMode(manifest, request);
  assertMaskFits(images);
  assertBoxesFit(manifest, request);
  const size = resolveRequestSize(manifest, request, images);
  const warnings = [...size.warnings, ...knobWarnings(request, manifest)];
  const base = sampling(request, manifest, profileName);
  const { negative, cfg } = withNegative(input, base, warnings);
  const style = styleOf(request);
  const worded = withTransparency(input, styledPrompt(request.prompt, style), warnings);
  const { transparent } = worded;
  const layout = withBoxes(worded.promptResolved, request.boxes, size);
  // no node reads a whole-frame strength in a job of detail areas alone: the frame's info must not show one
  const strength =
    mode.strength === undefined || detailOnly(input.detail, mode)
      ? undefined
      : (request.strength ?? mode.strength);
  const parentId = parentOf(images, manifest, request);
  const params = knobsOf(request, manifest);
  const pictures = jobPictures(images);
  return {
    warnings,
    job: (seed, jobId) => ({
      jobId,
      model: manifest.id,
      adapterVersion: input.adapterVersion,
      mode: request.mode,
      profile: profileName,
      prompt: request.prompt,
      ...layout,
      ...(style === undefined ? {} : { style }),
      negative,
      ...(request.topic === undefined ? {} : { topic: request.topic }),
      seed,
      width: size.width,
      height: size.height,
      ...(size.areaSide === undefined ? {} : { areaSide: size.areaSide }),
      ...drawAndDetail(size, input.detail, mode),
      ...(input.remove === undefined ? {} : { remove: input.remove }),
      ...(input.feather === undefined ? {} : { feather: input.feather }),
      steps: base.steps,
      cfg,
      ...(base.sampler === undefined ? {} : { sampler: base.sampler }),
      ...(base.scheduler === undefined ? {} : { scheduler: base.scheduler }),
      ...paramsField(params),
      ...(strength === undefined ? {} : { strength }),
      transparent,
      ...pictures,
      loras: [...input.loras],
      ...(input.files === undefined ? {} : { files: input.files }),
      ...(parentId === undefined ? {} : { parentId }),
      ...(request.of === undefined ? {} : { of: request.of }),
    }),
  };
};
