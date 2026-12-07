import { z } from 'zod';

import {
  AssetIdSchema,
  FrameIdSchema,
  ProjectIdSchema,
  SlugSchema,
  ThreadIdSchema,
  TurnIdSchema,
} from './ids.ts';
import { DetailRequestSchema, RemoveRequestSchema } from './area-mask.ts';
import { ImageInputNameSchema } from './image-input.ts';
import { LayoutBoxesSchema } from './layout-boxes.ts';
import { KnobValuesSchema } from './knob.ts';
import {
  ModeNameSchema,
  ModelIdSchema,
  ProfileNameSchema,
  RATIO,
  SAMPLING_FIELDS,
} from './manifest.ts';

/** The most seeds one request may expand to; a guard against `{ from: 0, to: 1e9 }`. */
export const MAX_SEEDS_PER_REQUEST = 64;

/** The longest style paragraph of a request, and the longest saved text of the library (`PRESET_TEXT_MAX`). */
export const STYLE_TEXT_MAX = 8000;

/** A named agent (`agent:scout`). */
export const AgentAuthorSchema = z.templateLiteral([
  'agent:',
  z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
]);
/** A named agent: `agent:<name>`. */
export type AgentAuthor = z.infer<typeof AgentAuthorSchema>;

/** Who acts: the user or a named agent (`agent:scout`). */
export const AuthorSchema = z.union([z.literal('user'), AgentAuthorSchema]);
/** Who acts: `user` or `agent:<name>`. */
export type Author = z.infer<typeof AuthorSchema>;

/** Which side acted, for a filter: the user, or any agent (`turns.list`, `frames.list`). */
export const AuthorKindSchema = z.enum(['user', 'agent']);
/** The user, or any agent. */
export type AuthorKind = z.infer<typeof AuthorKindSchema>;

/** An input image: an existing frame or an uploaded asset. */
export const ImageRefSchema = z.union([FrameIdSchema, AssetIdSchema]);
/** An input image reference. */
export type ImageRef = z.infer<typeof ImageRefSchema>;

/** The profile a request without one runs with: every manifest has it. One copy for core, the CLI and the SPA. */
export const DEFAULT_PROFILE_NAME = 'standard';

/** The format of a request that names none and has no init image to take it from. */
export const DEFAULT_ASPECT = '1:1';

/** A ratio such as `4:5`, or an explicit size the adapter rounds and limits. */
export const AspectSchema = z.union([
  z.string().regex(RATIO),
  z.strictObject({ width: z.int().positive(), height: z.int().positive() }),
]);
/** A ratio or an explicit size. */
export type Aspect = z.infer<typeof AspectSchema>;

/** The most a request's `size` may ask: the side of the square whose pixel count the frame has (a model's own limits clamp it). */
export const MAX_REQUEST_SIZE = 16384;

/**
 * «Розмір»: the side in px of the square whose area the frame has. A ratio laid at it gives the frame's width and
 * height (`sizeAtArea`): 1024 at 16:9 is 1360 × 765. Absent: the profile's own size.
 */
export const RequestSizeSchema = z.int().positive().max(MAX_REQUEST_SIZE);
/** «Розмір», the side of the square whose area the frame has. */
export type RequestSize = z.infer<typeof RequestSizeSchema>;

/** Why a request may not carry both a `size` (an area) and an explicit `{ width, height }` aspect. */
export const SIZE_WITH_ASPECT_MESSAGE =
  'Give either size (the area, with a ratio) or an explicit width and height, not both';

/** A seed: a non-negative safe integer (seeds left out are random 31-bit ones). */
export const SeedSchema = z.int().nonnegative();

/** The exclusive upper bound of a drawn seed: 2³¹, so a drawn seed is a non-negative 31-bit integer. */
export const SEED_LIMIT = 2 ** 31;

/** Seeds as a list, an inclusive range or a count of random ones. */
export const SeedsSchema = z.union([
  z.array(SeedSchema).min(1).max(MAX_SEEDS_PER_REQUEST),
  z
    .strictObject({ from: SeedSchema, to: SeedSchema })
    .refine((r) => r.from <= r.to && r.to - r.from < MAX_SEEDS_PER_REQUEST, {
      message: `Expected from <= to and at most ${String(MAX_SEEDS_PER_REQUEST)} seeds`,
    }),
  z.strictObject({ count: z.int().positive().max(MAX_SEEDS_PER_REQUEST) }),
]);
/** Seeds as a list, a range or a count. */
export type Seeds = z.infer<typeof SeedsSchema>;

/** What a request's `seeds` field asks for. */
type SeedPlan =
  | { readonly kind: 'given'; readonly seeds: readonly number[] }
  | { readonly kind: 'random'; readonly count: number };

/**
 * Reads the request's seeds: a list or an inclusive range is exactly that
 * (duplicates dropped, order kept); a count, or nothing at all (one), asks for random seeds
 * that the caller draws.
 */
export const planSeeds = (seeds: Seeds | undefined): SeedPlan => {
  if (seeds === undefined) {
    return { kind: 'random', count: 1 };
  }
  if (Array.isArray(seeds)) {
    return { kind: 'given', seeds: [...new Set<number>(seeds)] };
  }
  if ('count' in seeds) {
    return { kind: 'random', count: seeds.count };
  }
  const { from, to } = seeds;
  return {
    kind: 'given',
    seeds: Array.from({ length: to - from + 1 }, (_, index) => from + index),
  };
};

/**
 * Per-model overrides; dropped when the same request goes to another model. `params` are the model's own knobs by name
 * (`ManifestKnob`): no profile of a manifest sets one, so they are not in {@link SAMPLING_FIELDS}.
 */
export const AdvancedSchema = z.strictObject({
  ...SAMPLING_FIELDS,
  params: KnobValuesSchema.optional(),
});
/** Per-model overrides. */
export type Advanced = z.infer<typeof AdvancedSchema>;

/** One LoRA from the catalog by name; the manifest's default strength when absent. */
export const LoraUseSchema = z.strictObject({
  name: z.string().min(1),
  strength: z.number().optional(),
});
/** One LoRA in a request. */
export type LoraUse = z.infer<typeof LoraUseSchema>;

/**
 * What a request does when its model's parts are not in memory: `refuse` answers `MODEL_NOT_LOADED` at once
 * (an agent's default: it should learn at once), `wait` accepts the job into `waiting_model` (the SPA's default, L5).
 */
export const IF_NOT_LOADED_POLICIES = ['refuse', 'wait'] as const;
/** The policy of a request whose model is not in memory. */
export const IfNotLoadedSchema = z.enum(IF_NOT_LOADED_POLICIES);
/** The policy of a request whose model is not in memory. */
export type IfNotLoaded = z.infer<typeof IfNotLoadedSchema>;

/**
 * The model-agnostic generation request. `mode` is an open string that
 * `validateRequest` checks against the adapter's manifest.
 */
export const GenerationRequestSchema = z.strictObject({
  projectId: ProjectIdSchema,
  threadId: ThreadIdSchema,
  author: AuthorSchema.optional(),
  model: ModelIdSchema,
  mode: ModeNameSchema,
  /** What to draw. May be empty: `validateRequest` asks for it unless the mode takes none (`prompt: 'optional'`). */
  prompt: z.string(),
  /**
   * The topic of the frames' file names (`<topic>_<model>_<profile>_s<seed>`);
   * absent: the thread slug. Not part of the frame key.
   */
  topic: SlugSchema.optional(),
  /** Absent: the adapter's default negative, if the model has one. Empty: no negative, whatever the model's default. */
  negative: z.string().optional(),
  /**
   * The style paragraph, as text (the client resolves a saved style's name, as `onart run --profile` does a saved
   * profile; nothing is resolved by name here). `resolveRequest` appends it to the prompt, before the transparency dialect:
   * `prompt` stays the subject, `promptResolved` and so the frame key hold both. Blank or absent: no style.
   */
  style: z.string().max(STYLE_TEXT_MAX).optional(),
  refs: z.array(ImageRefSchema).optional(),
  init: ImageRefSchema.optional(),
  mask: ImageRefSchema.optional(),
  /**
   * Detail areas: the green areas of `mask` (red is the area edit's) are redrawn at the model's full working size and blended back
   * into `init`, after the area edit when the mask holds both. Needs `init` and `mask`, in a mode that takes a start image; the
   * frame keeps the init image's own size. Absent: no detail pass, and the request, its graph and its key are what they were.
   * An area's text is its own entry of `detail.areas` (matched by the area's own bounds), else `detail.prompt`, else the detail
   * kind's default text.
   */
  detail: DetailRequestSchema.optional(),
  /**
   * Remove areas: the blue areas of `mask` are taken away and the background continued through them, in a pass of their own
   * before the area edit. The studio finds them in the mask itself whenever the request edits an area (a mode that takes `init`
   * and `mask`), whoever painted it; this field only names their text and asks that the mask hold some (`remove-empty`). A mask
   * with no remove area (an old white one included) keeps the request, its graph and its key what they were. With remove or edit
   * areas the request's `prompt` may be empty: each kind's default text stands in.
   */
  remove: RemoveRequestSchema.optional(),
  /**
   * Layout boxes: each thing goes where its box stands, in a mode whose manifest names a `boxes` limit; another mode refuses them.
   * Absent: the request, its graph and its key are what they were.
   */
  boxes: LayoutBoxesSchema.optional(),
  /** The pictures of a mode's named inputs (`control`, `style`), by name (`ManifestMode.images`); `refs`, `init` and `mask` keep their own fields. */
  images: z.record(ImageInputNameSchema, z.array(ImageRefSchema)).optional(),
  profile: ProfileNameSchema.optional(),
  /**
   * The frame's shape: a ratio laid on the area, or an exact width × height. Absent: the init image's shape, or 1:1; in a
   * `firstRef` mode (an edit) the first ref's. Asked in an edit, it is the shape of the frame, and the model samples on an
   * empty latent of that size.
   */
  aspect: AspectSchema.optional(),
  /**
   * «Розмір»: the frame's area as the side of a square, with the `aspect` ratio laid on it (the ratio of the first
   * ref, or of the init image, when no `aspect` is given). Absent: the profile's own size. In every mode, edit included
   * (a `firstRef` mode keeps the ref's proportion and takes the area, unless an `aspect` is asked). Not with an explicit
   * `{ width, height }` aspect.
   * `generate.size` answers the size a request would get.
   */
  size: RequestSizeSchema.optional(),
  seeds: SeedsSchema.optional(),
  transparent: z.boolean().optional(),
  /** img2img strength, 0..1. */
  strength: z.number().min(0).max(1).optional(),
  advanced: AdvancedSchema.optional(),
  loras: z.array(LoraUseSchema).optional(),
  /** Bypass the frame cache: a new frame with a new id. */
  force: z.boolean().optional(),
  /**
   * The policy when the model is not in memory. Absent, the server derives it from the caller (`web` and
   * `shell` → `wait`, any other → `refuse`), so no stored request carries one (`StoredGenerationRequestSchema` omits it).
   */
  ifNotLoaded: IfNotLoadedSchema.optional(),
  /**
   * Makes the frame a new version of its base's card (the base is `init`, else the first ref, and must be an active
   * frame of the project) instead of a card of its own. It becomes the card's main when the user asks, or when the card's main
   * is not the user's. A base of another project becomes an asset: the flag is then ignored, with a warning. Never
   * stored in the turn (`StoredGenerationRequestSchema` omits it), so a rerun or «Застосувати параметри» is a new card.
   */
  asVersion: z.literal(true).optional(),
  /**
   * The frame whose request this one repeats on another model (`otherModelRequest`): the new frame records it as its `of`. Stored
   * in the turn like the rest, and never part of a frame key: the same pick twice answers from the gallery.
   */
  of: FrameIdSchema.optional(),
  /**
   * The frame an edit derives from when its `init` is an asset made from that frame's picture (a canvas grown by `frames.crop`):
   * the new frame's parent. An active frame of the request's project; stored in the turn like the rest, and never part of a frame key.
   */
  derivedFrom: FrameIdSchema.optional(),
});

/** The model-agnostic generation request. */
export type GenerationRequest = z.infer<typeof GenerationRequestSchema>;

/**
 * A request as read back from storage (a stored `Turn`): the same fields, but unknown keys
 * are dropped instead of rejected, at the top level and in `advanced` and `loras`, so a
 * request written by a newer version still parses. Never validates new input: use
 * `GenerationRequestSchema` for that.
 */
export const StoredGenerationRequestSchema = z.object({
  ...GenerationRequestSchema.omit({ ifNotLoaded: true, asVersion: true }).shape,
  advanced: z.object(AdvancedSchema.shape).optional(),
  loras: z.array(z.object(LoraUseSchema.shape)).optional(),
});
/** A request as read back from storage. */
export type StoredGenerationRequest = z.infer<typeof StoredGenerationRequestSchema>;

/**
 * Input of `generate.more`: more frames for a queued request, by exactly one of `count` (new random seeds) or `seeds` (those
 * seeds, a cancelled one of the turn brought back). Together, at most `MAX_SEEDS_PER_REQUEST` frames per request.
 */
export const MoreFramesInputSchema = z
  .strictObject({
    turnId: TurnIdSchema,
    count: z.int().positive().max(MAX_SEEDS_PER_REQUEST).optional(),
    seeds: z.array(SeedSchema).min(1).max(MAX_SEEDS_PER_REQUEST).optional(),
  })
  .refine((input) => (input.count === undefined) !== (input.seeds === undefined), {
    message: 'Give exactly one of count and seeds',
  });
/** Input of `generate.more`. */
export type MoreFramesInput = z.infer<typeof MoreFramesInputSchema>;
