import { InvalidArgumentError } from 'commander';

import {
  AspectSchema,
  AuthorSchema,
  baseModeOf,
  EDIT_MODE,
  IfNotLoadedSchema,
  ImageInputNameSchema,
  initModeOf,
  LayoutBoxesSchema,
  MAX_SEEDS_PER_REQUEST,
  maskModeOf,
  modesHolding,
  namedModeOf,
  refModeOf,
  SeedsSchema,
  textModeOf,
} from '@onart/contracts';

import type {
  Aspect,
  Author,
  IfNotLoaded,
  KnobValue,
  KnobValues,
  LayoutBoxes,
  LoraUse,
  ModelModeInfo,
  Seeds,
} from '@onart/contracts';

/** The author a command uses when `--author` is not given: the CLI is the agents' tool. */
export const DEFAULT_AUTHOR = 'agent:cli';

/**
 * `--author` as an author, `fallback` (the context's default author) when absent.
 * @throws {RangeError} when it is neither `user` nor `agent:<name>`.
 */
export const cliAuthorOf = (value: string | undefined, fallback: string): Author => {
  const author = AuthorSchema.safeParse(value ?? fallback);
  if (!author.success) {
    throw new RangeError(`"${value ?? ''}" is not an author: use user or agent:<name>`);
  }
  return author.data;
};

/**
 * Turns `--seed` and `--count` into the request's seeds: `42`, `1,2,3` (a list), `10-13` (an
 * inclusive range) or `--count 4` (four random seeds); none given leaves them to the studio.
 * @throws {RangeError} for a malformed spec, both options together, or more seeds than allowed.
 */
export function parseSeeds(spec: string | undefined, count: number | undefined): Seeds | undefined {
  if (spec !== undefined && count !== undefined) {
    throw new RangeError('Use either --seed or --count, not both');
  }
  if (count !== undefined) {
    return checkedSeeds({ count }, '--count');
  }
  if (spec === undefined) {
    return undefined;
  }
  const range = /^(\d+)-(\d+)$/.exec(spec);
  if (range?.[1] !== undefined && range[2] !== undefined) {
    return checkedSeeds({ from: Number(range[1]), to: Number(range[2]) }, '--seed');
  }
  if (!/^\d+(?:,\d+)*$/.test(spec)) {
    throw new RangeError(`"${spec}" is not a seed: use 42, 1,2,3 or 10-13`);
  }
  return checkedSeeds(spec.split(',').map(Number), '--seed');
}

/** The seeds the contract takes, or a `RangeError` that names the `option` they came from and the rule they broke. */
function checkedSeeds(seeds: unknown, option: '--seed' | '--count'): Seeds {
  const parsed = SeedsSchema.safeParse(seeds);
  if (!parsed.success) {
    const rule =
      option === '--count'
        ? `takes a whole number from 1 to ${String(MAX_SEEDS_PER_REQUEST)}`
        : `takes at most ${String(MAX_SEEDS_PER_REQUEST)} seeds, a range from low to high`;
    throw new RangeError(`${option} ${rule}`);
  }
  return parsed.data;
}

/** The `--aspect` / `--width` / `--height` options as typed. */
interface AspectFlags {
  readonly aspect?: string | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  /** `--size`: the area; it goes with a ratio, never with an exact size. */
  readonly size?: number | undefined;
}

/**
 * The request's aspect: `--aspect 4:5`, `--aspect 1024x768` or `--width` with `--height`
 * (the adapter rounds and limits an explicit size and warns about it).
 * @throws {RangeError} for a malformed value, a lone `--width` / `--height`, both forms, or an exact size with `--size`.
 */
export function parseAspect(flags: AspectFlags): Aspect | undefined {
  const parsed = parseAspectForms(flags);
  if (flags.size !== undefined && typeof parsed === 'object') {
    throw new RangeError(
      '--size is the area and goes with a ratio (--aspect 16:9); an exact size (--width --height, --aspect 1024x768) is not combined with it',
    );
  }
  return parsed;
}

function parseAspectForms(flags: AspectFlags): Aspect | undefined {
  const { aspect, width, height } = flags;
  if (aspect !== undefined && (width !== undefined || height !== undefined)) {
    throw new RangeError('Use either --aspect or --width and --height, not both');
  }
  if (aspect === undefined) {
    if (width === undefined && height === undefined) {
      return undefined;
    }
    if (width === undefined || height === undefined) {
      throw new RangeError('--width and --height go together');
    }
    return checkedAspect({ width, height });
  }
  const size = /^(\d+)x(\d+)$/i.exec(aspect);
  if (size?.[1] !== undefined && size[2] !== undefined) {
    return checkedAspect({ width: Number(size[1]), height: Number(size[2]) });
  }
  return checkedAspect(aspect);
}

function checkedAspect(aspect: unknown): Aspect {
  const parsed = AspectSchema.safeParse(aspect);
  if (!parsed.success) {
    throw new RangeError('--aspect is a ratio such as 4:5, or a size such as 1024x768');
  }
  return parsed.data;
}

/** What decides the default mode: the images the command brings. */
interface ModeInputs {
  readonly hasInit: boolean;
  /** A mask comes with the init image. */
  readonly hasMask?: boolean | undefined;
  readonly refCount: number;
  /** The names of the named inputs the command brings pictures for (`--image name=…`). */
  readonly names?: readonly string[] | undefined;
  /** The model's modes as `models.list` describes them; absent when the model is not listed. */
  readonly modes?: readonly ModelModeInfo[] | undefined;
}

/** The names a mode has by convention, used only when the model does not describe a mode that takes the images. */
const CONVENTIONAL = {
  init: 'img2img',
  area: 'inpaint',
  refs: EDIT_MODE,
  text: 't2i',
} as const;

/**
 * The mode when `--mode` is not given, found by what each of the model's modes takes (the panel picks the same way): an init
 * image with a mask takes the mask mode, an init image the image-to-image mode, references the mode that edits from a base
 * (else the one that only takes references), nothing the text mode. When the model has no such mode the conventional name is
 * returned and the studio refuses it by its own words; with no modes read (`modes` absent) a mask names the area edit, never a mode
 * that takes no mask.
 */
export function inferMode(inputs: ModeInputs): string {
  const names = inputs.names ?? [];
  const all = inputs.modes ?? [];
  // the pick goes on as it always did, among the modes that take the named pictures brought and need nothing more (`modesHolding`)
  const holding = modesHolding(all, names);
  // no mode takes them: the pick is among all the model's modes, so the studio refuses the picture (`image-not-taken`), not a mode that is not there
  const unheld = names.length > 0 && holding.length === 0;
  const modes = unheld ? all : holding;
  if (inputs.hasInit || inputs.refCount > 0) {
    return pictureMode(modes, inputs);
  }
  const picked = namedModeOf(modes, names) ?? textModeOf(modes) ?? (unheld ? all[0] : undefined);
  return picked?.name ?? CONVENTIONAL.text;
}

/** The mode for a command that brings an init image (with a mask, the mask mode) or references. */
function pictureMode(modes: readonly ModelModeInfo[], inputs: ModeInputs): string {
  if (inputs.hasInit) {
    const masked = inputs.hasMask === true;
    const picked = masked ? maskModeOf(modes) : initModeOf(modes);
    // modes not read (`modes` absent): a mask goes to the area edit's conventional name, never to a mode that takes no mask; a model
    // whose modes are read and has none keeps the image-to-image name, so the studio refuses the mask by its own words
    return (
      picked?.name ?? (masked && inputs.modes === undefined ? CONVENTIONAL.area : CONVENTIONAL.init)
    );
  }
  return (baseModeOf(modes) ?? refModeOf(modes))?.name ?? CONVENTIONAL.refs;
}

/**
 * `--image <name>=<file or id>`: a picture for the named input of a mode (`onart models` lists each mode's `inputs.images`). The
 * name is the part before the first `=` and must be a name the contract allows, so a path with an `=` stays whole.
 * @throws {RangeError} for a spec with no name or no picture, or a name `refs`, `init` or `mask` has its own option for.
 */
export function parseImageSpec(spec: string): { name: string; input: string } {
  const equals = spec.indexOf('=');
  const name = (equals === -1 ? '' : spec.slice(0, equals)).trim();
  const input = equals === -1 ? '' : spec.slice(equals + 1).trim();
  if (!ImageInputNameSchema.safeParse(name).success || input === '') {
    throw new RangeError(
      `"${spec}" is not a named image: use --image <name>=<file or id> (refs, init and mask have --ref, --init, --mask)`,
    );
  }
  return { name, input };
}

/** A request's named pictures as `--image` spells them (the inverse of {@link parseImageSpec}); none: absent. */
export const imageSpecs = (
  images: Readonly<Record<string, readonly string[]>> | undefined,
): string[] | undefined => {
  const specs = Object.entries(images ?? {}).flatMap(([name, list]) =>
    list.map((id) => `${name}=${id}`),
  );
  return specs.length === 0 ? undefined : specs;
};

/**
 * `--lora <name>[:<strength>]`: a catalog name (as `onart loras` prints it; `/` or `\\`, letter
 * case and the extension are forgiving) and an optional strength. The strength is whatever
 * follows the last `:` (a file name cannot hold one); the manifest's range is the studio's check.
 * @throws {RangeError} for an empty name or a strength that is not a number.
 */
export function parseLoraSpec(spec: string): LoraUse {
  const colon = spec.lastIndexOf(':');
  const name = (colon === -1 ? spec : spec.slice(0, colon)).trim();
  if (name === '') {
    throw new RangeError(`"${spec}" is not a LoRA: use --lora <name>[:<strength>]`);
  }
  if (colon === -1) {
    return { name };
  }
  const text = spec.slice(colon + 1).trim();
  const strength = text === '' ? Number.NaN : Number(text);
  if (!Number.isFinite(strength)) {
    throw new RangeError(`"${spec}": the strength after ":" must be a number, e.g. ${name}:0.8`);
  }
  return { name, strength };
}

/** A LoRA as `--lora` spells it: `name`, or `name:strength` (the inverse of {@link parseLoraSpec}). */
export const loraSpec = (lora: LoraUse): string =>
  lora.strength === undefined ? lora.name : `${lora.name}:${String(lora.strength)}`;

/**
 * `--param <name>=<value>`: one of the model's own knobs (`onart models` lists them). The value is `true` or `false` (a switch), a
 * number, else a choice's word; the model's range and list are the studio's check.
 * @throws {RangeError} for a spec with no name or no value.
 */
function parseParamSpec(spec: string): [string, KnobValue] {
  const equals = spec.indexOf('=');
  const name = (equals === -1 ? spec : spec.slice(0, equals)).trim();
  const text = equals === -1 ? '' : spec.slice(equals + 1).trim();
  if (name === '' || text === '') {
    throw new RangeError(`"${spec}" is not a knob: use --param <name>=<value>`);
  }
  if (text === 'true' || text === 'false') {
    return [name, text === 'true'];
  }
  return [name, Number.isFinite(Number(text)) ? Number(text) : text];
}

/** The knobs of `--param` options by name; a name given twice takes its last value. */
export const paramsOfSpecs = (specs: readonly string[] | undefined): KnobValues | undefined =>
  specs === undefined || specs.length === 0
    ? undefined
    : Object.fromEntries(specs.map(parseParamSpec));

/** Knob values as `--param` spells them (the inverse of {@link paramsOfSpecs}); none: absent. */
export const paramSpecs = (params: Readonly<KnobValues> | undefined): string[] | undefined =>
  params === undefined || Object.keys(params).length === 0
    ? undefined
    : Object.entries(params).map(([name, value]) => `${name}=${String(value)}`);

/**
 * The layout boxes of `--boxes`: the text of its file, a JSON list of boxes (`LayoutBoxesSchema`).
 * @throws {RangeError} when the text is not JSON or holds no valid list of boxes.
 */
export function parseBoxes(text: string): LayoutBoxes {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new RangeError(`--boxes is not JSON: ${(error as Error).message}`, { cause: error });
  }
  const boxes = LayoutBoxesSchema.safeParse(data);
  if (!boxes.success) {
    const [issue] = boxes.error.issues;
    const where = issue?.path.join('.') ?? '';
    throw new RangeError(
      `--boxes holds no valid list of boxes: ${where === '' ? '' : `${where}: `}${issue?.message ?? 'invalid'}`,
    );
  }
  return boxes.data;
}

/**
 * `--if-not-loaded refuse|wait` (commander's parser): what a request does when its model is not in memory. Absent, the studio
 * derives the policy from the caller: `onart` refuses (exit 7), the SPA waits.
 * @throws {InvalidArgumentError} for any other word.
 */
export function parseIfNotLoaded(value: string): IfNotLoaded {
  const policy = IfNotLoadedSchema.safeParse(value);
  if (!policy.success) {
    throw new InvalidArgumentError('expected refuse or wait');
  }
  return policy.data;
}
