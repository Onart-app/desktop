/**
 * Nodes the converter evaluates instead of copying: pure calculators over plain values whose result is the same on
 * every run. A link from one of them becomes the value, so the node that reads it holds a plain value the binder can bind and the
 * job can overwrite. Each function mirrors the engine's own node; one that cannot compute (an input is not a plain value of the
 * right kind) answers `undefined` and the node stays in the graph.
 */
import { evaluate, roundHalfEven } from './expression.ts';
import { extractJson } from './json-text.ts';

import type { Source } from './convert-context.ts';
import type { Value } from './widgets.ts';

/** The values a calculator reads, by input name. */
type Inputs = ReadonlyMap<string, unknown>;

/** The aspect ratios of `ResolutionSelector`, by the label the engine offers. */
const ASPECT_RATIOS: Readonly<Record<string, readonly [number, number]>> = {
  '1:1 (Square)': [1, 1],
  '2:3 (Portrait Photo)': [2, 3],
  '3:2 (Photo)': [3, 2],
  '3:4 (Portrait Standard)': [3, 4],
  '4:3 (Standard)': [4, 3],
  '9:16 (Portrait Widescreen)': [9, 16],
  '16:9 (Widescreen)': [16, 9],
  '21:9 (Ultrawide)': [21, 9],
};

/** `ResolutionSelector`: output 0 is the width, output 1 the height, from the aspect ratio and the megapixel target. */
function resolution(values: Inputs, slot: number): Value | undefined {
  const ratio = ASPECT_RATIOS[String(values.get('aspect_ratio'))];
  const megapixels = values.get('megapixels');
  const multiple = values.get('multiple');
  if (ratio === undefined || typeof megapixels !== 'number' || typeof multiple !== 'number') {
    return undefined;
  }
  const [wide, high] = ratio;
  const scale = Math.sqrt((megapixels * 1024 * 1024) / (wide * high));
  const side = slot === 0 ? wide : high;
  return roundHalfEven((side * scale) / multiple) * multiple;
}

/** `StringConcatenate`: the two strings joined by the delimiter. */
function concatenate(values: Inputs): Value | undefined {
  const [first, second, delimiter] = ['string_a', 'string_b', 'delimiter'].map((name) =>
    values.get(name),
  );
  return typeof first === 'string' && typeof second === 'string' && typeof delimiter === 'string'
    ? [first, second].join(delimiter)
    : undefined;
}

/** `StringReplace`: every occurrence of `find` replaced (split and join, so `$` in the text means nothing). */
function replace(values: Inputs): Value | undefined {
  const [text, find, by] = ['string', 'find', 'replace'].map((name) => values.get(name));
  return typeof text === 'string' &&
    typeof find === 'string' &&
    find !== '' &&
    typeof by === 'string'
    ? text.split(find).join(by)
    : undefined;
}

/** The pseudo-input a calculator reads the node's raw `widgets_values` from (`CustomCombo` keeps its options there). */
export const RAW_WIDGETS = '#widgets_values';

/** `ComfyMathExpression`: the expression over its numeric inputs; output 0 is the float, 1 the integer, 2 the truth value. */
function math(values: Inputs, slot: number): Value | undefined {
  const expression = values.get('expression');
  const names = new Map<string, number>();
  for (const [key, value] of values) {
    if (key.startsWith('values.') && (typeof value === 'number' || typeof value === 'boolean')) {
      names.set(key.slice('values.'.length), Number(value));
    }
  }
  const result = typeof expression === 'string' ? evaluate(expression, names) : undefined;
  if (result === undefined) {
    return undefined;
  }
  return [result, Math.trunc(result), result !== 0][slot];
}

/** `CustomCombo`: output 0 is the chosen text, 1 its index among the options the frontend saved after the choice and its index. */
function customCombo(values: Inputs, slot: number): Value | undefined {
  const choice = values.get('choice');
  const raw = values.get(RAW_WIDGETS);
  if (typeof choice !== 'string') {
    return undefined;
  }
  if (slot === 0) {
    return choice;
  }
  const index = Array.isArray(raw) ? (raw.slice(2) as unknown[]).indexOf(choice) : -1;
  return slot === 1 && index >= 0 ? index : undefined;
}

/** `JsonExtractString`: one key of the first JSON object in the text, as Python's `str()` shows it. */
function jsonKey(values: Inputs): Value | undefined {
  const [text, key] = ['json_string', 'key'].map((name) => values.get(name));
  return typeof text === 'string' && typeof key === 'string' ? extractJson(text, key) : undefined;
}

/** `ComfyNumberConvert`: output 0 is the value as a float, 1 as an integer (a text is read as a number, an integer first). */
function numberConvert(values: Inputs, slot: number): Value | undefined {
  const value = values.get('value');
  const number =
    typeof value === 'string' ? Number(value.trim() === '' ? Number.NaN : value) : Number(value);
  const known =
    typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string';
  return known && Number.isFinite(number) ? (slot === 0 ? number : Math.trunc(number)) : undefined;
}

/** The calculators by class: the value of output `slot` from the node's input values. */
export const FOLDERS: Readonly<
  Record<string, (values: Inputs, slot: number) => Value | undefined>
> = {
  ResolutionSelector: resolution,
  StringConcatenate: concatenate,
  StringReplace: replace,
  ComfyMathExpression: math,
  CustomCombo: customCombo,
  JsonExtractString: jsonKey,
  ComfyNumberConvert: numberConvert,
};

/** The string calculators: they stay in the graph where a job's prompt must reach through them (`TEXT_INPUTS`). */
export const TEXT_FOLDERS: readonly string[] = ['StringConcatenate', 'StringReplace'];

/**
 * The inputs a job's prompt reaches through (class → input): the text encoder's and the text generator's. A string
 * node feeding one stays in the graph (and so does every string node feeding that one), so the prompt is written where the template
 * types it and the text around it (the system prompt) stays the template's.
 */
export const TEXT_INPUTS: Readonly<Record<string, string>> = {
  CLIPTextEncode: 'text',
  TextGenerate: 'prompt',
};

/**
 * The text generators the converter leaves out (class → the input that holds their text): a prompt-expansion branch. The node that
 * reads one takes that input's text itself, so the generator, its model loader and everything that feeds it never enter the graph; the
 * studio's own prompt helper does the expansion before the job.
 */
export const EXPANDERS: Readonly<Record<string, string>> = {
  TextGenerateV2: 'prompt',
};

/**
 * The text inputs the converter does not follow (class → input): the node keeps the text it saved there, whatever feeds the input
 * (a caption builder, a box loop) is left out of the graph, and the job writes the prompt into the input.
 */
export const CUT_INPUTS: Readonly<Record<string, string>> = {
  TextEncodeMingImageEdit: 'prompt',
};

/**
 * The cut inputs whose caption a request's layout boxes stand in for (class → the most boxes the template's own loop runs): a mode
 * whose positive prompt is such an input takes boxes, up to that many.
 */
export const CUT_INPUT_BOXES: Readonly<Record<string, number>> = {
  TextEncodeMingImageEdit: 12,
};

/** The string nodes with two sides to type into, and the names of the sides. */
export const TYPED_SIDES: Readonly<Record<string, readonly [string, string]>> = {
  StringConcatenate: ['string_a', 'string_b'],
};

const FIXED_TITLE = /trigger|style|lora|prefix|suffix|system/i;
const TYPED_TITLE = /prompt/i;

/** How much a side looks like the text a user types: a promoted widget, a title that says prompt; words that say trigger or style count against. */
function typedScore(source: Source | undefined): number {
  const title = source?.title ?? '';
  return (
    (source?.promoted === true ? 2 : 0) +
    (TYPED_TITLE.test(title) ? 1 : 0) -
    (FIXED_TITLE.test(title) ? 2 : 0)
  );
}

/** The side of a two-sided string node the template types into, or `undefined` when it cannot tell. */
export function typedSide(
  sides: readonly [string, string],
  sources: Readonly<Record<string, Source | undefined>>,
): string | undefined {
  const [first, second] = sides.map((name) => typedScore(sources[name]));
  if (first === second) {
    return undefined;
  }
  return (first ?? 0) > (second ?? 0) ? sides[0] : sides[1];
}
