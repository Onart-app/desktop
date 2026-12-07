import {
  CfgSchema,
  DEFAULT_THREAD_SLUG,
  FrameIdSchema,
  ImageInputNameSchema,
  KnobValuesSchema,
  LAYOUT_BOX_WORDS_MAX,
  LAYOUT_BOXES_MAX,
  LayoutBoxInputSchema,
  LoraUseSchema,
  MAX_ACT_FRAMES,
  MAX_CFG,
  MAX_SEEDS_PER_REQUEST,
  ModeNameSchema,
  ModelIdSchema,
  PROFILE_NAME_MAX,
  SANDBOX_SLUG,
  SeedSchema,
  SlugSchema,
} from '@onart/contracts';
import { z } from 'zod';

import { runCommand } from '../../run-command.ts';
import { imageSpecs, loraSpec, paramSpecs } from '../../run-input.ts';
import { authorOf } from '../author.ts';
import { shapeTurn } from '../result.ts';
import { requireImageInput, turnTailFields, WAIT_SECONDS } from '../schemas.ts';
import { defineTool, onStudio } from '../tool-context.ts';

import type { CliFailure } from '../../failure.ts';
import type { RunFlags } from '../../run-flags.ts';
import type { CliOutcome } from '../../studio-call.ts';
import type { ToolContext } from '../tool-context.ts';

const IMAGE = 'a frm_/ast_ id or an absolute file path (E:\\… or /mnt/e/…)';

const GenerateInput = z.strictObject({
  prompt: z
    .string()
    .optional()
    .describe(
      'What to draw. Any language. Include the trigger words of the LoRAs you use. Empty or absent only for a mode that marks `prompt: "optional"` (a picture is all it takes), or with init and mask (the painted areas run their kinds\' default texts).',
    ),
  negative: z
    .string()
    .optional()
    .describe('What to avoid; the model default when absent, none when an empty string.'),
  project: SlugSchema.optional().describe(
    `Project slug (default "${SANDBOX_SLUG}", the agents' sandbox; projects list names them).`,
  ),
  thread: SlugSchema.optional().describe(
    `Thread slug in the project (default "${DEFAULT_THREAD_SLUG}").`,
  ),
  model: ModelIdSchema.optional().describe(
    "Model id (see models); the project's default when absent, else the studio's default (models marks it).",
  ),
  mode: ModeNameSchema.optional().describe(
    'Mode name of the model (t2i, img2img, edit …; `models` lists them); inferred from the images when absent, by what the modes of the model take (models lists it as inputs): init with mask gives the mode that takes a mask, init alone the image-to-image mode, refs the mode that edits from a base (inputs.size firstRef), nothing the text mode.',
  ),
  style: z
    .string()
    .optional()
    .describe(
      'Name of a saved style of the project or a global one (api_read presets.list with kind "style" and the project\'s projectId names them): its paragraph is added after the prompt, which stays the subject; another style is another frame. NOT_FOUND for an unknown name; an empty string drops the style that from brings.',
    ),
  name: z.string().optional().describe('Topic of the file names (slugified).'),
  refs: z
    .array(z.string())
    .optional()
    .describe(
      `Reference images, as many as the model's mode takes (models lists inputs.refs; the studio refuses more): ${IMAGE}.`,
    ),
  init: z
    .string()
    .optional()
    .describe(
      `Image to start from (img2img), or the base of a mask mode: ${IMAGE}. In a mode with a mask the frame has the base's own size (aspect, size, width and height are ignored with a warning) and the results are versions of the base's card when asVersion is true.`,
    ),
  mask: z
    .string()
    .optional()
    .describe(
      `Mask for init, only in a mode that takes one (a mode whose inputs.mask is true in models): ${IMAGE}. A PNG of exactly the init's width × height (else INVALID_INPUT, reason mask-size); its colour says what changes, 0 = keep: RED 255 = fix (redraw the area as it should look), BLUE 255 with red and green 0 = remove (the object goes, the background continues), GREEN = detail (a full-size pass); a white file is fix only. Alpha is not read. Give no prompt for an area with no words of its own: each kind runs its default text. Paint a hard edge: the studio grows and feathers it. The rest of the base comes back unchanged in colour; its alpha is exact where opaque or fully transparent, and a semi-transparent pixel may lose one step in 255 per pass.`,
    ),
  images: z
    .record(ImageInputNameSchema, z.array(z.string()))
    .optional()
    .describe(
      `Pictures for a mode's named inputs, by name, e.g. { control: [id or path] } (models lists each mode's inputs.images with its name and how many it takes; refs, init and mask keep their own fields): ${IMAGE}. The mode is inferred from the names when absent.`,
    ),
  boxes: z
    .array(LayoutBoxInputSchema)
    .min(1)
    .max(LAYOUT_BOXES_MAX)
    .optional()
    .describe(
      `Layout boxes, only for a mode whose models entry has \`boxes\` (its most; another mode is refused INVALID_INPUT): each thing is drawn where its box stands, in the order given. A box: x, y, w, h as fractions 0..1 of the frame (x, y its top left corner; a part past the frame is cut off), kind "text" (words are the exact text to write) or "object" (words describe it), words (up to ${String(LAYOUT_BOX_WORDS_MAX)} characters), colour "#rrggbb" optional. The prompt describes the whole frame.`,
    ),
  strength: z.number().min(0).max(1).optional().describe('How far img2img moves from init (0..1).'),
  profile: z
    .string()
    .min(1)
    .max(PROFILE_NAME_MAX)
    .optional()
    .describe(
      "Quality profile of the model (sketch, standard, detail or its own: they come first), or the name of one of the user's saved profiles (profiles list); a saved profile named like a profile of the model is not used (warnings says so). The model default when absent.",
    ),
  from: FrameIdSchema.optional().describe(
    "Start from the request this frame came from (its prompt, model, size…); the fields you give override it. Makes ONE new variant with a new random seed (like the user's Generate again for one frame; the stored number of seeds is not repeated, count makes more); pass seeds to keep one (the same seed returns the cached frame, force makes a new one). With a model other than the frame's the request is fitted to that model, keeps the frame's seed and records the frame it repeats; warnings name what the model did not take, and UNSUPPORTED_BY_MODEL comes back when it cannot take the pictures.",
  ),
  aspect: z
    .string()
    .optional()
    .describe(
      'A ratio such as "4:5" (laid on size, or on the profile area), or an exact size such as "1024x768". With init and no aspect the init keeps its proportion; with refs in an edit mode the first ref sets the proportion until you ask an aspect, and size is its area.',
    ),
  size: z
    .int()
    .positive()
    .optional()
    .describe(
      'The frame area as the side of a square in px (512, 1024, 2048 or any N): 16:9 at 1024 is 1360x765, the pixel count of 1024x1024, in the exact ratio. Goes with aspect; not with width/height. Whole pixels; a side outside the model limits is moved in (reported in warnings). Absent: the profile size.',
    ),
  width: z
    .int()
    .positive()
    .optional()
    .describe(
      'Exact width in px, with height (not with size): the frame has exactly this size. A side outside the model limits, or a frame past its largest pixel count, is refused (size-out-of-limits).',
    ),
  height: z.int().positive().optional().describe('Exact height in px, with width.'),
  seeds: z
    .array(SeedSchema)
    .min(1)
    .max(MAX_SEEDS_PER_REQUEST)
    .optional()
    .describe('Seeds, one frame each. Several seeds in one call, never a loop of calls.'),
  count: z
    .int()
    .min(1)
    .max(MAX_SEEDS_PER_REQUEST)
    .optional()
    .describe('This many random seeds instead of seeds.'),
  expand: z
    .boolean()
    .optional()
    .describe(
      `true: each {a|b} group of the prompt (a pipe inside one pair of braces, no nesting) gives one turn per combination, all on ONE set of seeds so they compare fairly; "a {red|blue} cube" is two turns. seeds / count are per combination; at most ${String(MAX_ACT_FRAMES)} frames in all, refused above it. The result is { turns: [...] }. Absent: braces are plain text.`,
    ),
  steps: z.int().positive().optional().describe('Sampler steps (the model default when absent).'),
  cfg: CfgSchema.optional().describe(
    `Guidance scale, 0 to ${String(MAX_CFG)} (the model default when absent; the slider's own range is in models).`,
  ),
  sampler: z.string().min(1).optional().describe('Sampler name (see models).'),
  scheduler: z.string().min(1).optional().describe('Scheduler name (see models).'),
  params: KnobValuesSchema.optional().describe(
    "The model's own knobs by name, e.g. { shift: 3 }: a number, true or false, or a choice's word. models lists a model's knobs with their ranges; a knob left out runs at the model's own value.",
  ),
  loras: z
    .array(LoraUseSchema)
    .optional()
    .describe('LoRAs by catalog name with an optional strength (see models, action loras).'),
  loraRecommended: z
    .boolean()
    .optional()
    .describe(
      "true: set what the LoRAs' own files and cards recommend (models, action lora_recommended shows it): a strength for each LoRA that has none, steps, cfg, sampler, scheduler and size where every LoRA that states one agrees, and the LoRAs' trigger words added to the prompt. What you give wins; warnings say what was set.",
    ),
  transparent: z
    .boolean()
    .optional()
    .describe('Ask for a transparent background (models that support it).'),
  asVersion: z
    .boolean()
    .optional()
    .describe(
      "true: the frame is a new version of its base's card (init, else the first of refs: an active frame of the project) instead of a card of its own. It becomes the card's main unless the card's main is the user's, then it waits in the history: frames {action: versions} shows it, frames {action: main} picks it. For an edit of a frame, not for a new picture.",
    ),
  ...turnTailFields({
    force:
      'Run again even when an identical frame exists. Leave off: the same request answers from the cache.',
    result: 'the frames',
    ifNotLoaded:
      'When the model is not in memory: refuse (default: MODEL_NOT_LOADED, nothing queued) or wait (the job waits until the user or you load the model).',
  }),
});

/** The first input path or id that is neither an id nor absolute. */
function pathFailure(input: z.infer<typeof GenerateInput>): CliFailure | undefined {
  for (const ref of input.refs ?? []) {
    const bad = requireImageInput('refs', ref);
    if (bad !== undefined) {
      return bad;
    }
  }
  for (const [name, list] of Object.entries(input.images ?? {})) {
    for (const ref of list) {
      const bad = requireImageInput(`images.${name}`, ref);
      if (bad !== undefined) {
        return bad;
      }
    }
  }
  return requireImageInput('init', input.init) ?? requireImageInput('mask', input.mask);
}

/** The `onart run` flags of a call. */
const flagsOf = (input: z.infer<typeof GenerateInput>, author: string): RunFlags => ({
  project: input.project,
  thread: input.thread,
  model: input.model,
  from: input.from,
  mode: input.mode,
  prompt: input.prompt,
  name: input.name,
  negative: input.negative,
  style: input.style,
  ref: input.refs,
  init: input.init,
  mask: input.mask,
  image: imageSpecs(input.images),
  boxList: input.boxes,
  lora: input.loras?.map(loraSpec),
  loraRecommended: input.loraRecommended,
  strength: input.strength,
  profile: input.profile,
  aspect: input.aspect,
  size: input.size,
  width: input.width,
  height: input.height,
  seed: input.seeds?.join(','),
  count: input.count,
  steps: input.steps,
  cfg: input.cfg,
  sampler: input.sampler,
  scheduler: input.scheduler,
  param: paramSpecs(input.params),
  transparent: input.transparent,
  force: input.force,
  asVersion: input.asVersion,
  expand: input.expand,
  ifNotLoaded: input.ifNotLoaded,
  author,
  wait: input.wait ?? true,
  waitTimeout: input.wait_timeout_s ?? WAIT_SECONDS,
});

/** `generate`: `onart run`. Paths are checked absolute before any call. */
export async function runGenerate(
  input: z.infer<typeof GenerateInput>,
  tool: ToolContext,
): Promise<CliOutcome> {
  const author = authorOf(tool.author, input.author);
  if (typeof author !== 'string') {
    return author;
  }
  const refused = pathFailure(input);
  if (refused !== undefined) {
    return refused;
  }
  const outcome = await onStudio(tool, (ctx) => runCommand(ctx, tool.io, flagsOf(input, author)));
  return shapeTurn(outcome);
}

/** The `generate` tool. */
export const generateTool = defineTool({
  name: 'generate',
  title: 'Generate images',
  description:
    'Make images from a prompt with a local model and return the frames with their file paths. One request per intent: several seeds in one call. If the wait runs out the result has status "running" and a turn id: continue with jobs {action: "wait"}, never submit again.',
  input: GenerateInput,
  annotations: {
    title: 'Generate images',
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  run: runGenerate,
});
