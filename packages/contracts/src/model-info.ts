import { z } from 'zod';

import { DIFFUSION_INSTALLED_STATES } from './diffusion.ts';
import { BytesSchema } from './download.ts';
import { ImageInputNameSchema } from './image-input.ts';
import { ModelKnobInfoSchema } from './knob.ts';
import { LAYOUT_BOXES_MAX } from './layout-boxes.ts';
import { PreviewDecoderNameSchema } from './manifest-catalog.ts';
import {
  CfgSchema,
  EDIT_MODE,
  EngineKindSchema,
  ModeNameSchema,
  ModelIdSchema,
  ProfileNameSchema,
} from './manifest.ts';
import { ModelRemoteSchema } from './remote-provider.ts';

import type { ModelKnobInfo } from './knob.ts';

/** The aspect presets every model offers, in the order the panel shows them. */
export const ASPECT_PRESETS = ['16:9', '4:3', '1:1', '3:4', '9:16'] as const;

const RatioSchema = z.string().regex(/^[1-9]\d{0,2}:[1-9]\d{0,2}$/);

/** What one mode takes, as the panel needs it: `refs` is `null` when the mode takes none. */
export const ModelModeInputsSchema = z.object({
  refs: z.object({ min: z.int().nonnegative(), max: z.int().positive() }).nullable(),
  init: z.boolean(),
  mask: z.boolean(),
  /** The mode's named picture inputs (`ManifestMode.images`), in the manifest's order; present only for a mode that has some. */
  images: z
    .array(
      z.object({
        name: ImageInputNameSchema,
        label: z.string().min(1).optional(),
        min: z.int().nonnegative(),
        max: z.int().positive(),
      }),
    )
    .optional(),
  /** The mode's own strength (how far an image-to-image frame moves from its start image, 0..1): present only for a mode that takes one. */
  strength: z.number().min(0).max(1).optional(),
  /**
   * Present only for `firstRef` (the frame has the first ref's proportion until a ratio or a size is asked) and `init` (the frame
   * is the init image's own size, whatever is asked): `generate.size` answers the size.
   */
  size: z.enum(['firstRef', 'init']).optional(),
  /** Present only for `firstRef`: the step the mode's area is snapped to (`firstRefGrid`), the one `firstRefSize` takes. */
  grid: z.int().positive().optional(),
});
/** What one mode takes. */
export type ModelModeInputs = z.infer<typeof ModelModeInputsSchema>;

/** One mode of a model: its name, its label and the inputs it takes. */
export const ModelModeInfoSchema = z.object({
  name: ModeNameSchema,
  label: z.string().min(1),
  inputs: ModelModeInputsSchema,
  /** A run showed this mode makes good pictures with the model: a mark on its card, never a gate. Present only when true. */
  recommended: z.literal(true).optional(),
  /** `optional`: the mode's graph has no text to write, so a request may leave the prompt empty (`ManifestMode.prompt`); absent: a prompt is required. */
  prompt: z.literal('optional').optional(),
  /** The names of the model's `knobs` this mode's graph has (`ManifestMode.knobs`); absent: all of them. */
  knobs: z.array(z.string().min(1)).optional(),
  /** `false`: the mode's graph has no place for LoRAs and a request with some is refused (`ManifestMode.loras`); absent: it takes them where the model does. */
  loras: z.literal(false).optional(),
  /** The most layout boxes a request on this mode may carry (`ManifestMode.boxes`); absent: the mode takes none. */
  boxes: z.int().min(1).max(LAYOUT_BOXES_MAX).optional(),
});
/** One mode of a model. */
export type ModelModeInfo = z.infer<typeof ModelModeInfoSchema>;

/** The model's knobs the mode has: its declared list (in the model's order), else every knob of the model. */
export const knobsOfMode = (
  info: Pick<ModelInfo, 'knobs'>,
  mode: Pick<ModelModeInfo, 'knobs'> | undefined,
): ModelKnobInfo[] => {
  const taken = mode?.knobs;
  return (info.knobs ?? []).filter((knob) => taken === undefined || taken.includes(knob.name));
};

/** Whether a request on `mode` may carry LoRAs: the model takes them and the mode's graph has a place for them. */
export const modeTakesLoras = (
  info: Pick<ModelInfo, 'supports'>,
  mode: Pick<ModelModeInfo, 'loras'> | undefined,
): boolean => info.supports.loras && mode?.loras !== false;

/** Whether the mode generates with an empty prompt (`prompt: 'optional'`): a picture is all it takes. */
export const promptOptional = (mode: Pick<ModelModeInfo, 'prompt'> | undefined): boolean =>
  mode?.prompt === 'optional';

/**
 * The mode that repaints a masked area of a base, found by its inputs and never by its name: the model's first mode
 * that takes an init image and a mask. Every door that infers a mode from a request's images picks the mask mode with it.
 */
export const maskModeOf = (modes: readonly ModelModeInfo[]): ModelModeInfo | undefined =>
  modes.find((mode) => mode.inputs.init && mode.inputs.mask);

/** Whether a mode needs a named picture (an input with a `min` of 1 or more): it cannot run on a prompt alone. */
const needsNamedImage = ({ inputs }: ModelModeInfo): boolean =>
  (inputs.images ?? []).some((input) => input.min > 0);

/** A mode that takes neither references nor an init image nor a mask, nor needs a named picture: plain text to image. */
const isTextOnly = (mode: ModelModeInfo): boolean =>
  mode.inputs.refs === null && !mode.inputs.init && !mode.inputs.mask && !needsNamedImage(mode);

/** A mode that takes references and needs nothing a request cannot give (no init image, no mask). */
export const takesRefs = ({ inputs }: Pick<ModelModeInfo, 'inputs'>): boolean =>
  inputs.refs !== null && !inputs.init && !inputs.mask;

/** A mode that takes an init image and no mask, and needs no reference (image to image). */
const isInitOnly = ({ inputs }: ModelModeInfo): boolean =>
  inputs.init && !inputs.mask && (inputs.refs === null || inputs.refs.min === 0);

/** The conventional name of the mode that takes references to be inspired by: only a tie-break. */
const REF_NAME = 'ref';

/** The first of `modes` named `name`, else the first (a name is a tie-break, never the test). */
const preferring = (modes: readonly ModelModeInfo[], name: string): ModelModeInfo | undefined =>
  modes.find((mode) => mode.name === name) ?? modes[0];

/** A mode that runs on a prompt alone though it may take references: none needed, and its frame's proportion is not a reference's. */
const runsOnPrompt = (mode: ModelModeInfo): boolean =>
  mode.inputs.refs?.min === 0 &&
  !mode.inputs.init &&
  !mode.inputs.mask &&
  mode.inputs.size !== 'firstRef' &&
  !needsNamedImage(mode);

/**
 * The model's text-to-image mode, found by its inputs and never its name: the first that takes nothing, else the first
 * that runs on a prompt alone. Undefined for a model that needs a picture.
 */
export const textModeOf = (modes: readonly ModelModeInfo[]): ModelModeInfo | undefined =>
  modes.find(isTextOnly) ?? modes.find(runsOnPrompt);

/** The model's image-to-image mode (an init image, no mask, no reference needed), found by its inputs: the first such mode. */
export const initModeOf = (modes: readonly ModelModeInfo[]): ModelModeInfo | undefined =>
  modes.find(isInitOnly);

/**
 * Whether the mode edits from a base, by its inputs: it takes references and its frame has the first reference's
 * proportion (`size: 'firstRef'`), so the first reference is the picture being edited. A frame made in it is a version of that base.
 */
export const editsFromBase = (mode: Pick<ModelModeInfo, 'inputs'>): boolean =>
  takesRefs(mode) && mode.inputs.size === 'firstRef';

/**
 * Whether a stored frame's mode edited from a base: read from the model's mode while the model has it, else (the model or the mode is
 * gone) by the conventional name stored frames carry.
 */
export const modeEditedFromBase = (
  name: string,
  modes: readonly ModelModeInfo[] | undefined,
): boolean => {
  const mode = modes?.find((one) => one.name === name);
  return mode === undefined ? name === EDIT_MODE : editsFromBase(mode);
};

/** The model's mode that edits from a base ({@link editsFromBase}); the one named `edit` wins among several. */
export const baseModeOf = (modes: readonly ModelModeInfo[]): ModelModeInfo | undefined =>
  preferring(modes.filter(editsFromBase), EDIT_MODE);

/**
 * The model's mode that takes references with no base: a reference mode that does not edit from one; the one named `ref` wins
 * among several. A model whose only reference mode is the base's takes its references there.
 */
export const refModeOf = (modes: readonly ModelModeInfo[]): ModelModeInfo | undefined =>
  preferring(
    modes.filter((mode) => takesRefs(mode) && !editsFromBase(mode)),
    REF_NAME,
  ) ?? modes.find(takesRefs);

/**
 * A built-in quality profile with every value resolved from the manifest. `cfgWithNegative` is
 * the cfg the resolver uses when a negative prompt is on (the same as `cfg` when the model
 * needs no raise); `default` marks the profile a request without one uses.
 */
export const ModelProfileInfoSchema = z.object({
  name: ProfileNameSchema,
  label: z.string().min(1),
  longSide: z.int().positive(),
  steps: z.int().positive(),
  cfg: CfgSchema,
  cfgWithNegative: CfgSchema,
  default: z.literal(true).optional(),
});
/** A built-in quality profile. */
export type ModelProfileInfo = z.infer<typeof ModelProfileInfoSchema>;

/**
 * The sides a frame of the model may have: each from `minSide` to `maxSide` (px), any whole value, and `maxPixels` the most
 * pixels a frame holds where the makers state one; the engine's grid is not shown.
 */
export const ModelLimitsSchema = z.object({
  minSide: z.int().positive(),
  maxSide: z.int().positive(),
  maxPixels: z.int().positive().optional(),
});
/** The sides a model draws. */
export type ModelLimits = z.infer<typeof ModelLimitsSchema>;

/**
 * Where the files a catalog model loads stand on this PC, in the catalog row's words (`installed` of `models.catalog`): `complete`,
 * `downloading`, `partial` or `none`. `bytes` is the size of the set and `missingBytes` what of it is not here. Judged by file name and
 * size, never by hash.
 */
const ModelFilesSummarySchema = z.object({
  installed: z.enum(DIFFUSION_INSTALLED_STATES),
  bytes: BytesSchema,
  missingBytes: BytesSchema,
  /** The roles of the chosen files that are not here (`diffusion`, `textEncoder`, `vae`), in the manifest's order; absent when none is missing. */
  missing: z.array(z.string().min(1)).optional(),
});
/** Where the files a catalog model loads stand on this PC. */
export type ModelFilesSummary = z.infer<typeof ModelFilesSummarySchema>;

/**
 * Which small decoder makes a model's sharp live preview: `name` is the engine's name for it (`taesdxl_decoder`), or
 * `null` when the model has none (a pixel-space format); `from` says where the answer comes from: `engine` (the held model's own
 * latent format, learned at its first load and kept per file) or `hint` (the manifest's `catalog.previewDecoder`, before any load).
 * `rgb` (only from the engine) says the latent format has the linear factors the plain preview maps through: `name: null` with
 * `rgb: false` is a model with no live picture at all. A model whose answer is unknown has no `previewDecoder`.
 */
export const PreviewDecoderInfoSchema = z.object({
  name: PreviewDecoderNameSchema.nullable(),
  rgb: z.boolean().optional(),
  from: z.enum(['engine', 'hint']),
});
/** Which small decoder makes a model's sharp live preview. */
export type PreviewDecoderInfo = z.infer<typeof PreviewDecoderInfoSchema>;

/**
 * The input of `models.list`: `missing` also lists the catalog models whose files are not all here (each with its `files`), so a cell
 * can say that files are missing, or how their download stands, for the model the user chose; default off, the models that can run now.
 */
export const ModelListInputSchema = z.strictObject({ missing: z.boolean().optional() }).optional();
/** The input of `models.list`. */
export type ModelListInput = z.infer<typeof ModelListInputSchema>;

/**
 * One model as the UI sees it (`models.list`): everything the parameter panel
 * draws, built from the adapter's manifest so a new model needs no UI code. `aspects` are the
 * presets of `ASPECT_PRESETS` and the model's own, from the widest to the tallest; `samplers` / `schedulers` are the
 * values `advanced` accepts, the manifest default first (empty: the model offers no choice);
 * `steps` and `cfg` are the ranges `advanced` accepts.

 * `limits` is the manifest's size rule for a free width and height: each side from `minSide` to
 * `maxSide` in whole pixels; absent when the manifest declares none (the panel then offers ratios only).

 * `default` marks the model a request with no model takes: the user's latest job's model, else the first
 * listed model that is not the stub; at most one model carries it, and core is its only owner. The SPA's composer, `onart run`
 * and `onart project add` read it instead of guessing.

 * The shape grows by optional fields only: downloadable files (`url`, `size`, `sha256`) will join
 * as an optional `files` entry, so a client built today keeps parsing the answer.
 */
export const ModelInfoSchema = z.object({
  id: ModelIdSchema,
  name: z.string().min(1),
  engine: EngineKindSchema,
  modes: z.array(ModelModeInfoSchema).min(1),
  profiles: z.array(ModelProfileInfoSchema).min(1),
  aspects: z.array(RatioSchema).min(1),
  steps: z.object({ min: z.int().positive(), max: z.int().positive() }),
  cfg: z.object({ min: z.number(), max: z.number(), step: z.number().positive() }),
  samplers: z.array(z.string().min(1)),
  schedulers: z.array(z.string().min(1)),
  /** The model's own knobs in the manifest's order, the engine's «advanced» ones last; absent: it has none. */
  knobs: z.array(ModelKnobInfoSchema).optional(),
  /**
   * Which of `samplers` / `schedulers` suit this model (the head of each list, its own pick first), when the studio widened the lists with
   * every name the engine offers; absent: the lists are all the model has.
   */
  suited: z
    .object({ samplers: z.array(z.string().min(1)), schedulers: z.array(z.string().min(1)) })
    .optional(),
  limits: ModelLimitsSchema.optional(),
  /** The profile «Деталізувати» renders at, from the manifest's `refine.to`; absent: the `detail` profile. */
  refine: z.object({ to: ProfileNameSchema }).optional(),
  default: z.literal(true).optional(),
  /** Where a model's files stand on this PC; absent for a model with no `sources` (the test stub). */
  files: ModelFilesSummarySchema.optional(),
  /** The model runs on a provider's server (it spends money and needs the provider's key); absent for a local model. */
  remote: ModelRemoteSchema.optional(),
  /** The decoder the model's sharp live preview needs; absent while unknown (never loaded and no hint). */
  previewDecoder: PreviewDecoderInfoSchema.optional(),
  supports: z.object({
    loras: z.boolean(),
    negative: z.boolean(),
    transparent: z.boolean(),
    /** Some text encoder variant has `cpu` (`canRunOnCpu`): «Моделі» draws its GPU / CPU switch. Present only when true. */
    cpuTextEncoder: z.boolean().optional(),
    /** The model takes LoRAs, so the «LoRA» section draws its Hugging Face view: the manifest's bases (`loras.hub`) or, with none, a search for its family. Present only when true. */
    loraHub: z.boolean().optional(),
  }),
});
/** One model as the UI sees it. */
export type ModelInfo = z.infer<typeof ModelInfoSchema>;
