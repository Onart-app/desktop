import { toPathData } from './icon-paths.ts';

/** One SVG element of an own icon: its tag and attributes, on the 20-unit grid (1 unit = 1 px of the 20 px icon). */
export type OwnNode = readonly [
  tag: 'path' | 'rect' | 'circle',
  attributes: Record<string, string | number>,
];

/** An icon of our own: its lines, and the same drawing filled (for a toggle that has a pressed form). */
export interface OwnDrawing {
  nodes: readonly OwnNode[];
  fill?: readonly OwnNode[];
}

/**
 * The width of every line of an icon: the stem of the Material Symbols the registry takes (Rounded, weight 500, optical size 20), so an
 * own icon and a library one sit side by side as one set. Caps and joins are round (`CIcon` sets them).
 */
export const STEM = 1.72;

/** Half the stem: how far a stroke reaches beyond its centre line. */
const REACH = STEM / 2;

/** Where a frame's centre line sits: its outer edge is 2.34 units from the grid's edge, as the glyphs' frames are. */
const EDGE = 3.2;
/** A frame's side on the grid, centre line to centre line. */
const SIDE = 20 - 2 * EDGE;
/** The corner radius of a frame's centre line (the outer corner is `RADIUS + REACH`). */
const RADIUS = 1.5;

const path = (d: string, extra: Record<string, string | number> = {}): OwnNode => [
  'path',
  { d, ...extra },
];
const rect = (
  x: number,
  y: number,
  size: readonly [width: number, height: number],
  rx = RADIUS,
): OwnNode => ['rect', { x, y, width: size[0], height: size[1], rx }];

/** The same element with more attributes of its own (a dash pattern, a fill). */
const paint = ([tag, attributes]: OwnNode, extra: Record<string, string | number>): OwnNode => [
  tag,
  { ...attributes, ...extra },
];

/** A solid dot of the stem's width on the grid (a handle). */
const dot = (cx: number, cy: number): OwnNode => [
  'circle',
  { cx, cy, r: STEM, fill: 'currentColor', stroke: 'none' },
];

/** The box of a rect and its corner radius, which a shape with the same outer edge as a stroked frame has. */
type Box = readonly [x: number, y: number, width: number, height: number, rx: number];

/** A frame's outer edge: what its stroke covers, as a solid shape's box. */
const outer = ([x, y, w, h, rx]: Box): Box => [
  x - REACH,
  y - REACH,
  w + STEM,
  h + STEM,
  rx + REACH,
];

/** A solid shape: the sub-paths as one path, the even-odd rule cutting each inner one out, no stroke, so it is exactly what its numbers say. */
const solid = (...parts: readonly string[]): OwnNode =>
  path(parts.join(''), { fill: 'currentColor', 'fill-rule': 'evenodd', stroke: 'none' });

const boxData = ([x, y, w, h, rx]: Box): string =>
  toPathData('rect', { x, y, width: w, height: h, rx }) ?? '';

/**
 * The frame of an aspect ratio `w:h`, its longer side `SIDE` long, and its solid form. The five presets are registered by name; the
 * registry draws any other ratio a model offers from its numbers (`ratio-21-9`).
 */
export const ratioDrawing = (w: number, h: number): OwnDrawing => {
  const width = w >= h ? SIDE : (SIDE * w) / h;
  const height = w >= h ? (SIDE * h) / w : SIDE;
  const [x, y] = [(20 - width) / 2, (20 - height) / 2];
  return {
    nodes: [rect(x, y, [width, height])],
    fill: [paint(rect(x, y, [width, height]), { fill: 'currentColor' })],
  };
};

/** The checker's cell: a quarter of the frame's opening with a gap to its edge, its corners softened. */
const CELL = 4.3;
const cell = (x: number, y: number): Box => [x, y, CELL, CELL, 0.6];

/** A pencil: its tip bottom left, its end top right, drawn as a closed outline (a stroke, or filled). */
const PENCIL = 'M7.2 12.8L9.8 12.3L14.8 7.3L12.7 5.2L7.7 10.2Z';

/** Where the window buttons' centre lines run on the grid, and a maximize square's side: about the visual size of the registry's `close`. */
const WIN_FROM = 5.5;
const WIN_TO = 14.5;
const WIN_SIDE = WIN_TO - WIN_FROM;

/** Dots round the area frame, twelve to its length. */
const AREA_DASH = '1 3.32';

/**
 * Glyphs Material Symbols does not have, drawn on the 20-unit grid with the glyphs' stem (`STEM`, round caps and joins; the stylesheet
 * sets them): the checker of «Прозорий фон», the edit area, the stack of versions, the memory stick struck through and the arrow into a
 * stick, the bookmark with an arrow into it, and the aspect frames. A toggle's `fill` is its pressed form.
 */
export const OWN_ICONS = {
  // «Прозорий фон»: a 1:1 frame holding a 2 × 2 checker; its top-left and bottom-right cells are filled. On, the frame is solid and those
  // two cells stay while the other two are cut out, so the checker reads from afar
  transparent: {
    nodes: [
      rect(EDGE, EDGE, [SIDE, SIDE]),
      paint(path(boxData(cell(5.7, 5.7))), { fill: 'currentColor', stroke: 'none' }),
      paint(path(boxData(cell(10, 10))), { fill: 'currentColor', stroke: 'none' }),
    ],
    fill: [
      solid(
        boxData(outer([EDGE, EDGE, SIDE, SIDE, RADIUS])),
        boxData(cell(10, 5.7)),
        boxData(cell(5.7, 10)),
      ),
    ],
  },
  // «Правити ділянку» (inpainting): a pencil in a frame of dots (an area, not the whole picture); on, the pencil is solid
  'edit-area': {
    nodes: [paint(rect(EDGE, EDGE, [SIDE, SIDE]), { 'stroke-dasharray': AREA_DASH }), path(PENCIL)],
    fill: [
      paint(rect(EDGE, EDGE, [SIDE, SIDE]), { 'stroke-dasharray': AREA_DASH }),
      paint(path(PENCIL), { fill: 'currentColor' }),
    ],
  },
  // «Очистити кадр»: a frame with a four-point sparkle in its middle
  clean: {
    nodes: [
      rect(EDGE, EDGE, [SIDE, SIDE]),
      path('M10 6.2L11.3 8.7L13.8 10L11.3 11.3L10 13.8L8.7 11.3L6.2 10L8.7 8.7Z'),
    ],
  },
  // the area editor's boxes tool: a frame with a handle on each corner, the box the user draws and drags by them
  'layout-boxes': {
    nodes: [
      rect(EDGE + 1, EDGE + 1, [SIDE - 2, SIDE - 2], 0.6),
      dot(EDGE + 1, EDGE + 1),
      dot(EDGE + SIDE - 1, EDGE + 1),
      dot(EDGE + 1, EDGE + SIDE - 1),
      dot(EDGE + SIDE - 1, EDGE + SIDE - 1),
    ],
  },
  // a box that holds an exact text to write: the letter's bar and stem
  'box-text': { nodes: [path('M5.6 5.8H14.4M10 5.8V14.4')] },
  // a box that holds an object to draw: a cube seen from a corner
  'box-object': {
    nodes: [path('M10 3.4L15.7 6.7V13.3L10 16.6L4.3 13.3V6.7ZM4.3 6.7L10 10L15.7 6.7M10 10V16.6')],
  },
  // «Відокремити»: two squares standing apart on the diagonal, the version that left the stack of `versions`
  detach: { nodes: [rect(EDGE, EDGE, [5.6, 5.6]), rect(11.2, 11.2, [5.6, 5.6])] },
  // the card's versions: a square with the edges of another one behind it, down and to the right; on, the front square is solid
  versions: {
    nodes: [
      rect(EDGE, EDGE, [9, 9]),
      path(
        'M15 7.4H15.3A1.5 1.5 0 0 1 16.8 8.9V15.3A1.5 1.5 0 0 1 15.3 16.8H8.9A1.5 1.5 0 0 1 7.4 15.3V15',
      ),
    ],
    fill: [
      paint(rect(EDGE, EDGE, [9, 9]), { fill: 'currentColor' }),
      path(
        'M15 7.4H15.3A1.5 1.5 0 0 1 16.8 8.9V15.3A1.5 1.5 0 0 1 15.3 16.8H8.9A1.5 1.5 0 0 1 7.4 15.3V15',
      ),
    ],
  },
  // the memory stick with a slash across it: the model leaves the GPU's memory (`memory-stick` is the glyph, the model comes in)
  'memory-stick-off': {
    nodes: [
      rect(EDGE, 5, [SIDE, 7]),
      path('M6.5 12V15.4M10 12V15.4M13.5 12V15.4'),
      path('M3.6 3.6L16.4 16.4'),
    ],
  },
  // «into RAM» (the no-room slot, «Перемістити в RAM»): an arrow enters a smaller stick from the left, never the download arrow or the slash
  'memory-to-ram': {
    nodes: [
      path('M2.8 8.2H7M5 6.2L7 8.2L5 10.2'),
      rect(9.2, 4.6, [7.6, 7.2]),
      path('M12.2 7.5V9M14.8 7.5V9M11.4 11.8V15.2M14.6 11.8V15.2'),
    ],
  },
  // «Зберегти промт» in a saved prompt's menu: the field's text goes DOWN INTO this bookmark (`prompt-save` is the save row's «+»: a new one)
  'prompt-update': {
    nodes: [
      path('M6.5 3.2H13.5A1.5 1.5 0 0 1 15 4.7V16.8L10 13.6L5 16.8V4.7A1.5 1.5 0 0 1 6.5 3.2Z'),
      path('M10 6V10.4M8 8.6L10 10.6L12 8.6'),
    ],
  },
  // the frameless window's buttons (one set with the registry's `close`): a line on the grid's centre, a square, and the same size of
  // square with another one behind it, up and to the right. Each reaches 5.5 to 14.5 on the centre lines
  'window-minimize': { nodes: [path('M5.5 10H14.5')] },
  'window-maximize': { nodes: [rect(WIN_FROM, WIN_FROM, [WIN_SIDE, WIN_SIDE])] },
  'window-restore': {
    nodes: [
      rect(WIN_FROM, 8, [6.5, 6.5]),
      path('M9 5.5H13A1.5 1.5 0 0 1 14.5 7V10.5A1.5 1.5 0 0 1 13 12'),
    ],
  },
  'ratio-16-9': ratioDrawing(16, 9),
  'ratio-4-3': ratioDrawing(4, 3),
  'ratio-1-1': ratioDrawing(1, 1),
  'ratio-3-4': ratioDrawing(3, 4),
  'ratio-9-16': ratioDrawing(9, 16),
} as const satisfies Record<string, OwnDrawing>;
