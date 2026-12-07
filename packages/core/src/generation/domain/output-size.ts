import {
  areaSides,
  DEFAULT_ASPECT,
  DEFAULT_DRAW_GRID,
  firstRefGrid,
  firstRefSize,
  fitSide,
  ratioOfAspect,
  sizeAtArea,
} from '@onart/contracts';

import { drawBox } from './draw-box.ts';

import type {
  Aspect,
  AreaSides,
  DrawBox,
  Manifest,
  ManifestProfile,
  ModeInputs,
  ResolvedImage,
} from '@onart/contracts';

/** What decides an output size. */
export interface SizeInput {
  readonly aspect: Aspect | undefined;
  readonly mode: ModeInputs;
  readonly profile: ManifestProfile;
  readonly limits: Manifest['limits'];
  /** The first ref, whose size a `firstRef` mode follows. */
  readonly first: ResolvedImage | undefined;
  /** The init image: with no aspect given, a mode with an init keeps its aspect. */
  readonly init: ResolvedImage | undefined;
  /** «Розмір»: the side of the square whose area the frame has; absent: the profile's `longSide`. */
  readonly size?: number | undefined;
  /** The largest `longSide` among the model's profiles: a `firstRef` mode with no `areaMax` bounds its area side by it, so `size` cannot ask past it. */
  readonly maxLongSide: number;
}

/** A size and what had to be bent to reach it. */
export interface ResolvedSize {
  readonly width: number;
  readonly height: number;
  readonly warnings: string[];
  /** A `firstRef` mode: the area side its encoder takes, a multiple of 32 (the `size` bounded by the model's largest profile, or the profile's own `longSide` when that is off 32); absent when the profile's `longSide` is already one. */
  readonly areaSide?: number;
  /** The box the engine draws when the frame's exact size is off the model's grid (see {@link drawBox}); absent when it is on it. */
  readonly draw?: DrawBox;
}

const label = (width: number, height: number): string => `${String(width)}×${String(height)}`;

/** An area side rounded to the `firstRef` mode's grid. */
const snapArea = (side: number, grid: number): number =>
  Math.max(grid, Math.round(side / grid) * grid);

/** The grid the engine draws in: the manifest's `multipleOf`, 8 without limits. */
const gridOf = (limits: Manifest['limits']): number => limits?.multipleOf ?? DEFAULT_DRAW_GRID;

/** Whether a side is outside the model's tested range. */
const outside = (side: number, limits: Manifest['limits']): boolean =>
  limits !== undefined && (side < limits.minSide || side > limits.maxSide);

/** The area side a `firstRef` mode draws for the request's `size`: capped at the mode's largest, snapped to its grid. */
interface Area {
  readonly side: number;
  readonly grid: number;
  readonly cap: number;
}

/** The warning for a `size` the `firstRef` mode moved: past its largest area, or off its grid. */
const areaWarnings = (input: SizeInput, area: Area): string[] => {
  if (input.size === undefined || input.size === area.side) {
    return [];
  }
  return input.size > area.cap
    ? [
        `The size ${String(input.size)} was capped to ${String(area.side)}: this mode takes at most ${String(area.cap)}`,
      ]
    : [
        `The size ${String(input.size)} was adjusted to ${String(area.side)}: this mode takes it in steps of ${String(area.grid)}`,
      ];
};

/** What a `firstRef` mode with no shape asked bent: a `size` past its cap or off its grid, a size off the model's range. */
const firstRefWarnings = (
  input: SizeInput,
  size: { width: number; height: number },
  area: Area,
): string[] => {
  const warnings = areaWarnings(input, area);
  const { limits } = input;
  if (limits !== undefined && (outside(size.width, limits) || outside(size.height, limits))) {
    warnings.push(
      `The size ${label(size.width, size.height)} is outside the model's tested range ${String(limits.minSide)}..${String(limits.maxSide)} px`,
    );
  }
  return warnings;
};

/** The shape a request lays on the area: the tile it names, else the init's own proportion, else the default tile. */
const shapeFor = ({ aspect, init }: SizeInput): string | number => {
  if (typeof aspect === 'string') {
    return aspect;
  }
  return init === undefined ? DEFAULT_ASPECT : init.width / init.height;
};

/** The aspect or init that a size warning names, in the author's words. */
const asked = ({ aspect }: SizeInput): string => {
  if (aspect === undefined) {
    return 'of the init image';
  }
  return typeof aspect === 'string' ? aspect : label(aspect.width, aspect.height);
};

/** The warning for a size that had to be bent into the model's limits. */
const adjusted = (input: SizeInput, width: number, height: number): string =>
  `The size ${asked(input)} was adjusted to ${label(width, height)} to fit the model's limits`;

/**
 * A shape laid on an area: the tile asked, else the init's own proportion, else 1:1, in whole pixels (`sizeAtArea`: a tile on its
 * lattice, a proportion rounded, scaled into the limits as a whole); or an explicit `{ width, height }` exactly as asked.
 * A warning only when a side had to be moved into the limits.
 */
const fromAspect = (input: SizeInput, area: number): ResolvedSize => {
  const { aspect, limits } = input;
  const explicit = typeof aspect === 'object' ? aspect : undefined;
  if (explicit === undefined) {
    const shape = shapeFor(input);
    const size = sizeAtArea(shape, area, limits);
    const ratio = typeof shape === 'number' ? shape : ratioOfAspect(shape);
    const raw = areaSides(ratio, area, limits);
    const bent = outside(Math.round(raw.width), limits) || outside(Math.round(raw.height), limits);
    return { ...size, warnings: bent ? [adjusted(input, size.width, size.height)] : [] };
  }
  const width = fitSide(explicit.width, limits);
  const height = fitSide(explicit.height, limits);
  const bent = width !== explicit.width || height !== explicit.height;
  return { width, height, warnings: bent ? [adjusted(input, width, height)] : [] };
};

/**
 * A `firstRef` mode (an edit). With no shape asked the frame has the first ref's proportion at an area side, with no scale
 * into the limits. The side is the request's `size`, bounded by the model's largest profile, or the profile's own
 * `longSide`, snapped to 32 (`areaSide`, the encoder's step) — set whenever the snap moved it or the request set the area, so a
 * `size` equal to a profile's gives that profile's frame. With an `aspect` (a ratio or a width × height) the frame has that shape
 * as in any other mode, on the same area; the adapter then samples on an empty latent of the size instead of the first ref's own.
 */
const fromFirstRef = (input: SizeInput, first: ResolvedImage): ResolvedSize => {
  const grid = firstRefGrid(input.mode, input.limits);
  const cap = input.mode.areaMax ?? input.maxLongSide;
  const asksArea = input.size !== undefined;
  const side = snapArea(
    input.size === undefined ? input.profile.longSide : Math.min(input.size, cap),
    grid,
  );
  const area: Area = { side, grid, cap };
  const named = asksArea || side !== input.profile.longSide;
  const areaField = named ? { areaSide: side } : {};
  if (input.aspect !== undefined) {
    const shaped = fromAspect(input, asksArea ? side : input.profile.longSide);
    return {
      ...shaped,
      warnings: [...areaWarnings(input, area), ...shaped.warnings],
      ...areaField,
    };
  }
  const size = firstRefSize(first, side, grid);
  return { ...size, warnings: firstRefWarnings(input, size, area), ...areaField };
};

/**
 * The box a base's frame is drawn in. Within the model's limits the frame is the base itself and the adapter lays the base and
 * the mask into the box at `left` / `top`; past them the adapter scales the base into the box of the same proportion and area
 * brought into the limits (`scaled`) and gives the base's own size back. `undefined` when the base is on the grid and in range.
 */
const initDraw = (init: AreaSides, limits: Manifest['limits']): DrawBox | undefined => {
  const grid = gridOf(limits);
  if (!outside(init.width, limits) && !outside(init.height, limits)) {
    return drawBox(init, grid);
  }
  const sampled = sizeAtArea(init.width / init.height, Math.sqrt(init.width * init.height), limits);
  const box = drawBox(sampled, grid);
  return {
    width: box?.width ?? sampled.width,
    height: box?.height ?? sampled.height,
    left: 0,
    top: 0,
    scaled: true,
  };
};

/** The init image's own size, and a warning for each shape the request asked that this mode cannot honour. */
const fromInit = (input: SizeInput, init: ResolvedImage): ResolvedSize => {
  const own = label(init.width, init.height);
  const warnings: string[] = [];
  if (input.aspect !== undefined) {
    warnings.push(
      `The aspect ${asked(input)} was ignored: this mode keeps the base's own size ${own}`,
    );
  }
  if (input.size !== undefined) {
    warnings.push(
      `The size ${String(input.size)} was ignored: this mode keeps the base's own size ${own}`,
    );
  }
  const draw = initDraw(init, input.limits);
  return {
    width: init.width,
    height: init.height,
    warnings,
    ...(draw === undefined ? {} : { draw }),
  };
};

/** The size with the box its engine draws it in (a frame off the grid), when it is not the init-sized rule's own. */
const withDraw = (size: ResolvedSize, limits: Manifest['limits']): ResolvedSize => {
  const draw = drawBox(size, gridOf(limits));
  return draw === undefined ? size : { ...size, draw };
};

/**
 * The output size of one request, one rule for every mode: a frame is a proportion laid on an
 * area. The area is the request's `size`, else the profile's `longSide` (the side of a square with that pixel count). The
 * proportion is the ratio asked, else the init's own, else 1:1 (`sizeAtArea`: a tile on its lattice, scaled into the limits as a
 * whole, in whole pixels); a `firstRef` mode (an edit) takes the first ref's proportion when no ratio is asked, at the same
 * area (`firstRefSize`: the area side is `size` bounded by the model's largest profile and snapped to 32, the proportion is not
 * scaled into the limits). An explicit `{ width, height }` is taken exactly as asked. A bend the author did not ask for (a side
 * moved into the limits) is a warning; the scale into the limits is not.
 * The frame's size is exact; when it is off the model's grid `draw` is the box the engine draws it in (`drawBox`), cut to the
 * frame on save.
 * A mode of `size: 'init'` (inpainting) has the init image's own width × height exactly, whatever is asked: its mask is tied to
 * those pixels. A ratio or a size in the request is ignored with a warning.
 * @throws {Error} for a `firstRef` mode without a ref, or an `init` mode without an init image: validation rules that out upstream.
 */
export const resolveSize = (input: SizeInput): ResolvedSize => {
  if (input.mode.size === 'init') {
    if (input.init === undefined) {
      throw new Error('an init-size mode needs an init image');
    }
    return fromInit(input, input.init);
  }
  if (input.mode.size === 'firstRef') {
    if (input.first === undefined) {
      throw new Error('a firstRef mode needs a ref');
    }
    return withDraw(fromFirstRef(input, input.first), input.limits);
  }
  return withDraw(fromAspect(input, input.size ?? input.profile.longSide), input.limits);
};
