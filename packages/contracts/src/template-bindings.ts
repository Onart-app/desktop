import { z } from 'zod';

import { ImageInputNameSchema } from './image-input.ts';
import { KnobNameSchema } from './knob.ts';

/** A node id of the flattened graph: the UI id, a subgraph's inner node as `<outer>:<inner>`. */
export const NodeIdSchema = z.string().regex(/^\d+(?::\d+)*$/);

/** One input of one node: where a job value is written. */
export const TemplateSlotSchema = z.strictObject({ node: NodeIdSchema, input: z.string().min(1) });
/** One input of one node: where a job value is written. */
export type TemplateSlot = z.infer<typeof TemplateSlotSchema>;

/**
 * A picture slot of a template's own graph: the `LoadImage` `image` input a job's picture is written into. `drop` lists the optional
 * inputs that take its picture (an encoder's optional slot, `ReferenceLatent`'s latent) and are removed when the job has none, so the
 * nodes that only the picture fed leave the graph; absent when the graph cannot run without the picture.
 */
export const PictureSlotSchema = TemplateSlotSchema.extend({
  drop: z.array(TemplateSlotSchema).min(1).optional(),
});
/** A picture slot of a template's own graph. */
export type PictureSlot = z.infer<typeof PictureSlotSchema>;

/**
 * Where a template's own graph takes the fixed picture fields of a job (the graph an edit template converts to, not one a recipe
 * made): `refs` the slots the references fill in order, `init` the start picture's slot, `mask` the inputs that hold the mask the
 * studio's soft mask replaces, `fit` the `pixels` input of the node that makes the sampler's latent from a picture, which a job scales
 * to the size it draws. Absent: the graph takes no such picture.
 */
export const PicturesSchema = z.strictObject({
  refs: z.array(PictureSlotSchema).min(1).optional(),
  init: PictureSlotSchema.optional(),
  mask: z.array(TemplateSlotSchema).min(1).optional(),
  fit: TemplateSlotSchema.optional(),
});
/** Where a template's own graph takes a job's pictures. */
export type Pictures = z.infer<typeof PicturesSchema>;

/** A size target: the latent, and any `ModelSampling*` node that carries a width and a height. */
const SizeSchema = z.strictObject({
  node: NodeIdSchema,
  /** The input names of the width and the height on that node. */
  width: z.string().min(1),
  height: z.string().min(1),
  /** The latent's `batch_size` input; a job always makes one frame, so it is written 1. */
  batch: z.string().min(1).optional(),
});

/**
 * The MODEL output of the diffusion loader that feeds the sampler: where the LoRA chain is spliced in. Not an input
 * to write a value into, so it stays out of the graph's hash.
 */
export const ModelOutputSchema = z.strictObject({
  node: NodeIdSchema,
  /** The index of the loader's MODEL output. */
  output: z.int().nonnegative(),
});
/** The MODEL output of the diffusion loader that feeds the sampler (also the shape of `clip`: one output of one loader). */
export type ModelOutput = z.infer<typeof ModelOutputSchema>;

/** An output of a node the graph reads: the loader's or the decode's `[node, output]`. */
const NodeOutputSchema = z.strictObject({ node: NodeIdSchema, output: z.int().nonnegative() });

/**
 * How a start image's strength reaches the sampler path: `denoise` is a literal 0..1 on `node` (the sampler or its scheduler);
 * `sigmas` a SIGMAS link on the sampler that a `SplitSigmasDenoise` is spliced into; `startAt` the first step of a `KSamplerAdvanced`
 * chain, steps · (1 − strength).
 */
const StrengthAnchorSchema = z.discriminatedUnion('by', [
  z.strictObject({ by: z.literal('denoise'), node: NodeIdSchema, input: z.string().min(1) }),
  z.strictObject({ by: z.literal('sigmas'), node: NodeIdSchema, input: z.string().min(1) }),
  z.strictObject({ by: z.literal('startAt'), node: NodeIdSchema, input: z.string().min(1) }),
]);

/**
 * The picture slots of a text encoder: the input names in the order refs fill them (`images.image_1`), the input
 * that takes the VAE, the `resolution` input with its step (the encoder sizes its references to that area), and the index of its
 * LATENT output. Absent parts are what the encoder lacks.
 */
const RefsAnchorSchema = z.strictObject({
  node: NodeIdSchema,
  slots: z.array(z.string().min(1)).min(1),
  vae: z.string().min(1).optional(),
  resolution: z.strictObject({ input: z.string().min(1), step: z.int().positive() }).optional(),
  latent: z.int().nonnegative().optional(),
});

/**
 * What a graph recipe acts on, found by the binder and read again from any stored graph: the sampler's latent input,
 * the VAE the decode reads, the output input holding the picture, how a strength lands, the encoder's picture slots and the text
 * encoder loader's `device`. Not inputs to write a value into, so they stay out of the graph's hash.
 */
export const RecipeAnchorsSchema = z.strictObject({
  latent: TemplateSlotSchema,
  vae: NodeOutputSchema,
  picture: TemplateSlotSchema,
  strength: StrengthAnchorSchema.optional(),
  refs: RefsAnchorSchema.optional(),
  device: TemplateSlotSchema.optional(),
});
/** What a graph recipe acts on. */
export type RecipeAnchors = z.infer<typeof RecipeAnchorsSchema>;

/**
 * Where a knob's value lands: the literal inputs of the graph it replaces (`slots`, a name that repeats on several nodes
 * moves together), or a node spliced in when a job sets it (`splice`: a `class` node whose `input` takes the value, and whose
 * link `at` held, which `through` names as the new node's input, and `at` then reads the new node). A job that leaves it at its default keeps the entry's graph.
 */
export const KnobBindingSchema = z.union([
  z.strictObject({ slots: z.array(TemplateSlotSchema).min(1) }),
  z.strictObject({
    splice: z.strictObject({
      class: z.string().min(1),
      input: z.string().min(1),
      through: z.string().min(1),
      at: TemplateSlotSchema,
    }),
  }),
]);
/** Where a knob's value lands. */
export type KnobBinding = z.infer<typeof KnobBindingSchema>;

/**
 * Where each job value lands in a template's graph. `negative` is absent when the template feeds its negative
 * from `ConditioningZeroOut` (the trace stops there). `files` holds one slot per manifest source role.

 * A prompt reaches every slot of its role: `positive` / `negative` is the base sampler's text, `positiveAlso` / `negativeAlso` the
 * other inputs that carry the same text (a refiner's encoders, the `clip_l` of a FLUX encoder). Absent when there is none.
 */
export const TemplateBindingsSchema = z.strictObject({
  output: NodeIdSchema,
  positive: TemplateSlotSchema,
  negative: TemplateSlotSchema.optional(),
  positiveAlso: z.array(TemplateSlotSchema).min(1).optional(),
  negativeAlso: z.array(TemplateSlotSchema).min(1).optional(),
  /** Absent when the graph has no noise to seed (`DisableNoise`): the model then takes no seed (`features.seed` false). */
  seed: TemplateSlotSchema.optional(),
  /** Absent when the template's schedule holds no step count (`ManualSigmas`): the model's step count is fixed. */
  steps: TemplateSlotSchema.optional(),
  cfg: TemplateSlotSchema.optional(),
  /** Absent when the sampler is a node that holds no name (`SamplerLCM`): the model's sampler is fixed. */
  sampler: TemplateSlotSchema.optional(),
  /** Absent for a sigma schedule with no scheduler name (`SDTurboScheduler`). */
  scheduler: TemplateSlotSchema.optional(),
  /**
   * The inputs that set the drawn size, written with the job's size. A slot may hold a link (a size read from a picture with
   * `GetImageSize`): the job's literal takes its place. Empty when the sampler starts on a picture's own latent.
   */
  size: z.array(SizeSchema),
  files: z.record(z.string().min(1), TemplateSlotSchema),
  /** Absent when the sampler's model does not trace back to a loader: the entry takes no LoRAs then. */
  model: ModelOutputSchema.optional(),
  /** Where each of the manifest's knobs lands; absent for an entry with none. */
  knobs: z.record(KnobNameSchema, KnobBindingSchema).optional(),
  /** Where each named image input lands: one `LoadImage` `image` slot per picture the input takes, in order; absent for an entry with none. */
  images: z.record(ImageInputNameSchema, z.array(PictureSlotSchema).min(1)).optional(),
  /** Where the graph takes a job's references, start picture and mask; absent for a graph that makes the picture from text alone or whose pictures a recipe adds. */
  pictures: PicturesSchema.optional(),
  /** What the start image, area edit and references recipes act on; absent when the graph has no place for them. */
  recipe: RecipeAnchorsSchema.optional(),
  /**
   * The CLIP output of the loader the positive encoder's `clip` input comes from (through the nodes that patch it): where the
   * text-encoder half of a LoRA is spliced in (`LoraLoader`). Absent when the encoder's clip does not end at a loader; a LoRA with
   * encoder keys then keeps the model-only node and warns. Not an input to write a value into, so it stays out of the graph's hash.
   */
  clip: ModelOutputSchema.optional(),
});
/** Where each job value lands in a template's graph. */
export type TemplateBindings = z.infer<typeof TemplateBindingsSchema>;

/** Compares flattened node ids by their numeric segments, so `9` < `57` < `57:3`. */
export function compareNodeIds(a: string, b: string): number {
  const left = a.split(':').map(Number);
  const right = b.split(':').map(Number);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? -1) - (right[index] ?? -1);
    if (difference !== 0) {
      return difference;
    }
  }
  return 0;
}
