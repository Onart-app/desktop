import type { DetailAreaPrompt, IfNotLoaded, LayoutBoxes, RemoveRequest } from '@onart/contracts';

/** The options of `onart run` as commander hands them over; see `program.ts` for their help. */
export interface RunFlags {
  /** `--from <frm_...>`: the stored request of this frame is the start; every other option overrides it. */
  readonly from?: string | undefined;
  /** `--refine <frm_...>`: the request «Деталізувати» makes for this frame (`run-refine.ts`). */
  readonly refine?: string | undefined;
  /** The frame the request repeats on another model (`GenerationRequest.of`); set by `--from` with another `--model`, not an option. */
  readonly of?: string | undefined;
  readonly project?: string | undefined;
  readonly thread?: string | undefined;
  readonly model?: string | undefined;
  readonly mode?: string | undefined;
  readonly prompt?: string | undefined;
  readonly promptFile?: string | undefined;
  /** `--name`: the topic of the frames' file names. */
  readonly name?: string | undefined;
  readonly negative?: string | undefined;
  readonly negativeFile?: string | undefined;
  /** `--style <name>`: a saved style of the project (or a global one), sent as `request.style` text; `--style ""` sends none. */
  readonly style?: string | undefined;
  /** The style text of a stored request (`--from`); not an option. `--style` replaces it. */
  readonly styleText?: string | undefined;
  readonly ref?: readonly string[] | undefined;
  readonly init?: string | undefined;
  readonly mask?: string | undefined;
  /** `--image <name>=<file or id>`, repeatable: a picture for a mode's named input (`onart models` lists each mode's `inputs.images`). */
  readonly image?: readonly string[] | undefined;
  /** `--lora <name>[:<strength>]`, repeatable. */
  readonly lora?: readonly string[] | undefined;
  /** `--lora-recommended`: set the run's LoRA strengths, steps, cfg, sampler, scheduler and size from what the LoRAs' files and cards recommend; an option given by hand wins. */
  readonly loraRecommended?: boolean | undefined;
  /**
   * `--detail-strength <n>`: detail areas on the request: the green areas of `--mask` are redrawn at full size and blended back, after
   * the area edit when the mask holds one; with `--refine` the frame's own prompt, no area edit.
   */
  readonly detailStrength?: number | undefined;
  /** `--detail-prompt <text>` (or `-file`): one text every detail area is redrawn from (`detail.prompt`); with `--refine` no assistant is called. */
  readonly detailPrompt?: string | undefined;
  readonly detailPromptFile?: string | undefined;
  /** `--detail-brief <text>` (or `-file`), with `--refine`: the short brief the assistant writes the area prompts by (`prompt.detail`'s `instruction`). */
  readonly detailBrief?: string | undefined;
  readonly detailBriefFile?: string | undefined;
  /** The areas' own texts of a stored request (`--from`); not an option. They name their areas by bounds, so they hold for the same mask. */
  readonly detailAreas?: readonly DetailAreaPrompt[] | undefined;
  /** The remove areas of a stored request (`--from`); not an option: the studio finds blue areas in a mask itself. A new `--mask` replaces it. */
  readonly remove?: RemoveRequest | undefined;
  /** `--boxes <file.json>` (`-` for stdin): the layout boxes, each thing where its box stands (`GenerationRequest.boxes`); the run reads them into `boxList`. */
  readonly boxes?: string | undefined;
  /** The layout boxes of a stored request (`--from`) or of `--boxes` once read; not an option. `--boxes` replaces a stored list. */
  readonly boxList?: LayoutBoxes | undefined;
  readonly strength?: number | undefined;
  /** `--profile`: a built-in profile of the model, or the name of one of the user's saved profiles (`profiles.list`). */
  readonly profile?: string | undefined;
  readonly aspect?: string | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  /** `--size`: Size, the side of the square whose area the frame has (`GenerationRequest.size`). */
  readonly size?: number | undefined;
  readonly seed?: string | undefined;
  readonly count?: number | undefined;
  readonly steps?: number | undefined;
  readonly cfg?: number | undefined;
  readonly sampler?: string | undefined;
  readonly scheduler?: string | undefined;
  /** `--param name=value`, repeatable: the model's own knobs (`onart models` lists them). */
  readonly param?: readonly string[] | undefined;
  readonly transparent?: boolean | undefined;
  readonly force?: boolean | undefined;
  /** `--as-version`: the frame is a new version of its base's card (the init image, else the first ref), not a card of its own. */
  readonly asVersion?: boolean | undefined;
  /** `--expand`: `{a|b}` groups of the prompt become one turn per combination, on one set of seeds. */
  readonly expand?: boolean | undefined;
  readonly author?: string | undefined;
  readonly wait?: boolean | undefined;
  /** `--if-not-loaded`: what a model that is not in memory does; absent, `onart` refuses (exit 7). */
  readonly ifNotLoaded?: IfNotLoaded | undefined;
  /** Seconds a `--wait` may take. */
  readonly waitTimeout?: number | undefined;
}

/** Options that cannot be given together: a later layer that sets one of a group replaces the whole group of the layer below. */
const EXCLUSIVE: readonly (readonly (keyof RunFlags)[])[] = [
  ['prompt', 'promptFile'],
  ['negative', 'negativeFile'],
  ['detailPrompt', 'detailPromptFile', 'detailAreas'],
  ['mask', 'remove'],
  ['boxes', 'boxList'],
  ['style', 'styleText'],
  ['aspect', 'width', 'height'],
  ['seed', 'count'],
];

/** The options that bring images: given without `--mode`, the stored mode no longer fits and is inferred again. */
const IMAGE_OPTIONS: readonly (keyof RunFlags)[] = ['ref', 'init', 'mask', 'image'];

/** The knobs of two layers by name: `over` wins a name both set, the rest of `base` stays (unlike a list, which replaces the list). */
function paramsLayer(base: RunFlags, over: RunFlags): Pick<RunFlags, 'param'> {
  if (base.param === undefined || over.param === undefined) {
    return {};
  }
  const named = (spec: string): string => spec.slice(0, Math.max(0, spec.indexOf('='))).trim();
  const given = new Set(over.param.map(named));
  return { param: [...base.param.filter((spec) => !given.has(named(spec))), ...over.param] };
}

/**
 * `over` on top of `base`: an option `over` sets replaces the one below (a list replaces the list, `--param` merges by name); setting one option of an
 * exclusive group (`--prompt` / `--prompt-file`, `--aspect` / `--width` / `--height`, `--seed` / `--count`) drops the group below,
 * so a stored size does not clash with `--aspect`; `--size` and an exact `--width` / `--height` replace each other. Images given without `--mode` drop the stored mode.
 */
export function layerFlags(base: RunFlags, over: RunFlags): RunFlags {
  const isSet = (key: keyof RunFlags): boolean => over[key] !== undefined;
  const dropped = new Set<string>(EXCLUSIVE.filter((group) => group.some(isSet)).flat());
  // an area and an exact size exclude each other (the request check refuses both)
  if (isSet('size')) {
    dropped.add('width').add('height');
  }
  if (isSet('width') || isSet('height')) {
    dropped.add('size');
  }
  if (IMAGE_OPTIONS.some(isSet) && !isSet('mode')) {
    dropped.add('mode');
  }
  const kept = Object.entries(base).filter(([key]) => !dropped.has(key));
  const set = Object.entries(over).filter(([, value]) => value !== undefined);
  return { ...Object.fromEntries(kept), ...Object.fromEntries(set), ...paramsLayer(base, over) };
}
