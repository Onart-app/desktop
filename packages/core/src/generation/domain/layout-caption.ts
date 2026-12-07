import { AppError } from '@onart/contracts';

import type { GenerationRequest, LayoutBox, Manifest } from '@onart/contracts';

/** The grid the engine's box nodes put a box on: 0 to 1000 along each side. */
const GRID = 1000;

/** What the template leaves of the style fields when no style is asked: the caption's own lines, empty. */
const NO_LIGHTING = '';
const NO_STYLE = '; ; aesthetics: ';

const BASE_RELATION = 'Base layer: fills the whole canvas, behind every other layer.';
const BOX_RELATION = 'Sits above the layers listed before it.';
const WHOLE_CANVAS = 'cx: 0.500, cy: 0.500, w: 1.000, h: 1.000';

/** The frame's size, as the caption names the canvas. */
export interface CaptionSize {
  readonly width: number;
  readonly height: number;
}

/** Python's `round`: a half goes to the even neighbour (the engine's box nodes round this way, `Math.round` would not). */
const roundHalfEven = (value: number): number => {
  const floor = Math.floor(value);
  const rest = value - floor;
  if (rest === 0.5) {
    return floor % 2 === 0 ? floor : floor + 1;
  }
  return rest < 0.5 ? floor : floor + 1;
};

/** A fraction of the frame on the 0..1000 grid. */
const onGrid = (fraction: number): number =>
  Math.max(0, Math.min(GRID, roundHalfEven(fraction * GRID)));

/** The text as the inside of a JSON string: quotes, backslashes and line breaks escaped. */
const escaped = (text: string): string => JSON.stringify(text).slice(1, -1);

/**
 * Three decimals of `sum / 2000`, the way the template's format node prints a centre. A half of a thousandth that the number holds
 * exactly goes to the even neighbour, as Python prints it (`toFixed` would take the larger).
 */
const centre = (sum: number): string => {
  const exactHalf = sum % 2 === 1 && sum % 125 === 0;
  if (!exactHalf) {
    return (sum / 2000).toFixed(3);
  }
  const low = Math.floor(sum / 2);
  return ((low % 2 === 0 ? low : low + 1) / GRID).toFixed(3);
};

/** Three decimals of a span between two grid lines. */
const span = (from: number, to: number): string => ((to - from) / GRID).toFixed(3);

const greatestDivisor = (a: number, b: number): number => (b === 0 ? a : greatestDivisor(b, a % b));

/** The canvas as the template names it: the ratio reduced, then the pixels (`7:9, 896 × 1152 px`). */
const canvasOf = ({ width, height }: CaptionSize): string => {
  const divisor = greatestDivisor(width, height);
  return `${String(width / divisor)}:${String(height / divisor)}, ${String(width)} × ${String(height)} px`;
};

/** A colour as the layer's `color_specs`: the box's one colour in capitals, or an empty list. */
const coloursOf = (colour: string | undefined): string =>
  colour === undefined ? '[]' : `["${colour.toUpperCase()}"]`;

/** One layer's line: its description, where it stands, how it relates to the layers before it, and its colours. */
const layerLine = (layer: {
  description: string;
  coordinates: string;
  relation: string;
  colours: string;
}): string =>
  `  {"description": "${layer.description}", "coordinates": "${layer.coordinates}", "hierarchy_and_relation": "${layer.relation}", "color_specs": ${layer.colours}}`;

/** Where a box stands: the centre and the size of its rectangle on the 0..1000 grid of the frame. */
const coordinatesOf = (box: LayoutBox): string => {
  const top = onGrid(box.y);
  const left = onGrid(box.x);
  const bottom = onGrid(box.y + box.h);
  const right = onGrid(box.x + box.w);
  return `cx: ${centre(left + right)}, cy: ${centre(top + bottom)}, w: ${span(left, right)}, h: ${span(top, bottom)}`;
};

/** What a box says about its layer: the exact text of a text box, the words of an object box. */
const descriptionOf = (box: LayoutBox): string =>
  box.kind === 'text' ? `Text layer reading \\"${escaped(box.words)}\\". ` : escaped(box.words);

/**
 * The text the Ming edit template's own box loop builds for a request's boxes: its caption, a canvas (the ratio and the pixels of
 * the frame) and the layers, the whole frame first and each box above the ones before it, in the order drawn. `prompt` is the
 * description of the whole frame; the style fields stay empty, as the template leaves them. Where a box holds a colour the first
 * one also stands on the whole-frame layer, as the template's own node chain reads the first palette it finds. Pure; the same text
 * the engine's nodes give for the same boxes, except that quotes and line breaks in the words are escaped, so the caption stays valid.
 */
export const layoutCaption = (
  prompt: string,
  boxes: readonly LayoutBox[],
  size: CaptionSize,
): string => {
  const base = layerLine({
    description: `${prompt.trim() === '' ? '' : escaped(prompt)} `,
    coordinates: WHOLE_CANVAS,
    relation: BASE_RELATION,
    colours: coloursOf(boxes.find((box) => box.colour !== undefined)?.colour),
  });
  const layers = boxes.map((box) =>
    layerLine({
      description: descriptionOf(box),
      coordinates: coordinatesOf(box),
      relation: BOX_RELATION,
      colours: coloursOf(box.colour),
    }),
  );
  return `{"canvas_settings": {"aspect_ratio": "${canvasOf(size)}", "ambient_lighting": "${NO_LIGHTING}", "image_style": "${NO_STYLE}"}, "layers": [\n${[base, ...layers].join(',\n')}\n]}`;
};

/**
 * Refuses a request whose boxes the model's mode does not take: a mode that declares no `boxes` limit takes none, one that does takes
 * at most that many.
 * @throws {AppError} `INVALID_INPUT` with `details.reason` `boxes-not-taken` or `boxes-too-many`, naming the model and the mode.
 */
export const assertBoxesFit = (
  manifest: Pick<Manifest, 'id' | 'label' | 'modes'>,
  request: Pick<GenerationRequest, 'mode' | 'boxes'>,
): void => {
  const { boxes } = request;
  if (boxes === undefined) {
    return;
  }
  const limit = manifest.modes[request.mode]?.boxes;
  const details = { model: manifest.id, mode: request.mode, boxes: boxes.length, limit };
  if (limit === undefined) {
    throw new AppError(
      'INVALID_INPUT',
      `${manifest.label} takes no layout boxes in mode ${request.mode}`,
      {
        details: { reason: 'boxes-not-taken', ...details },
      },
    );
  }
  if (boxes.length > limit) {
    throw new AppError(
      'INVALID_INPUT',
      `${manifest.label} takes at most ${String(limit)} layout boxes in mode ${request.mode}, got ${String(boxes.length)}`,
      { details: { reason: 'boxes-too-many', ...details } },
    );
  }
};
