import {
  AppError,
  AREA_CHANNELS,
  AREA_MIN,
  featherRadius,
  MASK_BLUR_RADIUS,
} from '@onart/contracts';

import { smallestSide } from '../domain/detail-boxes.ts';
import { detailOf } from './detail-areas.ts';

import type {
  AreaKind,
  GenerationRequest,
  ResolvedDetail,
  ResolvedFeather,
  ResolvedRemove,
} from '@onart/contracts';
import type { ChannelPixels } from '../domain/detail-boxes.ts';
import type { ReadMaskChannel } from './detail-areas.ts';

/** What a request's areas settle to: the area edit's text and the detail and remove passes. */
export interface AreaPasses {
  /** The text of the area edit: the request's prompt, else the edit kind's default when the request edits an area. */
  readonly prompt: string;
  readonly detail: ResolvedDetail | undefined;
  readonly remove: ResolvedRemove | undefined;
  /** The feather of the edit and remove passes where their smallest area is small; undefined where every area is large. */
  readonly feather: ResolvedFeather | undefined;
}

/** What settles the texts: each kind's default, and whether the request edits an area (a mode that takes a mask, given one). */
export interface AreaDefaults {
  readonly texts: Readonly<Record<AreaKind, string>>;
  readonly areaEdit: boolean;
}

/** Whether a channel of the mask holds any painted pixel. */
const painted = (pixels: ChannelPixels | undefined): boolean =>
  pixels?.values.some((value) => value >= AREA_MIN) === true;

/**
 * The feather of a channel's painted areas: the radius of its smallest area (`featherRadius`), set only below `MASK_BLUR_RADIUS`, so
 * a mask of large areas keeps the job it always made.
 */
function featherOf(pixels: ChannelPixels | undefined): number | undefined {
  const side = pixels === undefined ? undefined : smallestSide(pixels);
  const radius = side === undefined ? MASK_BLUR_RADIUS : featherRadius(side);
  return radius < MASK_BLUR_RADIUS ? radius : undefined;
}

/** A reader that asks the studio for each channel of a mask once: the areas of one request are read from the same pictures. */
function readOnce(read: ReadMaskChannel | undefined): ReadMaskChannel | undefined {
  if (read === undefined) {
    return undefined;
  }
  const answers = new Map<string, Promise<ChannelPixels>>();
  return (ref, channel) => {
    const key = `${ref}:${channel}`;
    const answer = answers.get(key) ?? read(ref, channel);
    answers.set(key, answer);
    return answer;
  };
}

/**
 * The blue channel of the mask when it holds remove areas. The studio finds them in the mask itself, by the contract's channel rule,
 * whenever the request edits an area (a mask mode, given a mask), so a mask from any client counts, whoever painted it; `remove` only
 * names their text and asks that the mask hold some. An old white mask holds none, so its request keeps the passes it always had.
 * @throws {AppError} `INTERNAL` when a request with `remove` meets a studio with no reader for masks; `INVALID_INPUT` with
 * `details.reason` `remove-empty` when a request with `remove` has a mask that holds no remove area.
 */
async function removeAreasOf(
  read: ReadMaskChannel | undefined,
  request: Pick<GenerationRequest, 'remove' | 'mask'>,
  areaEdit: boolean,
): Promise<ChannelPixels | undefined> {
  const asked = request.remove !== undefined;
  const { mask } = request;
  if (mask === undefined || (!asked && !areaEdit)) {
    return undefined;
  }
  const blue = read === undefined ? undefined : await read(mask, AREA_CHANNELS.remove);
  if (painted(blue)) {
    return blue;
  }
  if (asked) {
    throw removeRefusal(read === undefined);
  }
  return undefined;
}

/** The mask's painted remove (blue) and edit (red) channels; a kind the request does not run is not read. */
interface Channels {
  readonly blue: ChannelPixels | undefined;
  readonly red: ChannelPixels | undefined;
}

/** Reads the remove channel (`removeAreasOf`) and, where an edit pass can run (a mask mode, or remove areas before it), the edit channel. */
async function channelsOf(
  read: ReadMaskChannel | undefined,
  request: Pick<GenerationRequest, 'remove' | 'mask'>,
  areaEdit: boolean,
): Promise<Channels> {
  const blue = await removeAreasOf(read, request, areaEdit);
  const { mask } = request;
  if (read === undefined || mask === undefined || !(areaEdit || blue !== undefined)) {
    return { blue, red: undefined };
  }
  return { blue, red: await read(mask, AREA_CHANNELS.edit) };
}

/** The feather of the edit and remove passes, each where its smallest area is small. */
function feathersOf({ blue, red }: Channels): ResolvedFeather | undefined {
  const edit = painted(red) ? featherOf(red) : undefined;
  const remove = featherOf(blue);
  return edit === undefined && remove === undefined
    ? undefined
    : { ...(edit === undefined ? {} : { edit }), ...(remove === undefined ? {} : { remove }) };
}

/** Why a request with `remove` cannot run: the studio has no mask reader, or the mask holds no remove area. */
const removeRefusal = (noReader: boolean): AppError =>
  noReader
    ? new AppError('INTERNAL', 'Remove areas cannot be read: the studio has no mask reader')
    : new AppError(
        'INVALID_INPUT',
        'The mask holds no remove area: paint one in its blue channel',
        {
          details: { reason: 'remove-empty' },
        },
      );

/**
 * The detail pass of a request: what `detailOf` settles for a request with `detail`. A request that edits an area and has no `detail`
 * still details the green areas its mask holds, at the defaults (`detail: {}`); a mask with none has no detail pass.
 */
async function detailPassOf(
  read: ReadMaskChannel | undefined,
  request: Pick<GenerationRequest, 'detail' | 'mask'>,
  defaults: AreaDefaults,
): Promise<ResolvedDetail | undefined> {
  const text = defaults.texts.detail;
  const { mask } = request;
  const implied = request.detail === undefined && defaults.areaEdit;
  if (!implied || read === undefined || mask === undefined) {
    return detailOf(read, request, text);
  }
  return painted(await read(mask, AREA_CHANNELS.detail))
    ? detailOf(read, { ...request, detail: {} }, text)
    : undefined;
}

/** Whether a request that edits an area read its mask and found no edit, remove or detail area in it. */
const readButEmpty = (
  read: boolean,
  defaults: AreaDefaults,
  { blue, red }: Channels,
  detail: ResolvedDetail | undefined,
): boolean =>
  read && defaults.areaEdit && !painted(red) && blue === undefined && detail === undefined;

/**
 * Why a mask that holds no area cannot run: every pass would change nothing.
 * @throws {AppError} `INVALID_INPUT` with `details.reason` `empty-mask`.
 */
const emptyMaskRefusal = (): AppError =>
  new AppError(
    'INVALID_INPUT',
    'The mask holds no area to change: paint an edit, remove or detail area',
    { details: { reason: 'empty-mask' } },
  );

/**
 * Settles the areas of a request: each kind's text and the passes it runs. The edit area takes the request's prompt, else the edit
 * default; the remove areas `remove.prompt`, else the remove default, never the request's prompt (it is the edit areas' and may name what
 * the remove areas take away); the detail areas their own entry, else `detail.prompt`, else the detail default. A text of one kind never
 * reaches another kind's areas, and a request with no remove areas keeps the prompt and the boxes it always had.
 * The edit and remove passes take the feather of their smallest painted area (`feather`). A request that edits an area details the green
 * areas of its mask with or without `detail`; a mask that holds detail areas and no edit or remove area makes the detail pass `alone`: no
 * edit pass runs.
 * @throws {AppError} as `detailOf` and the remove read: `INVALID_INPUT` (`detail-empty`, `detail-area-missed`, `detail-area-twice`,
 * `remove-empty`, and `empty-mask` when a request that edits an area has a mask that paints none), `INTERNAL` with no mask reader.
 */
export async function areaPassesOf(
  read: ReadMaskChannel | undefined,
  request: Pick<GenerationRequest, 'detail' | 'remove' | 'mask' | 'prompt'>,
  defaults: AreaDefaults,
): Promise<AreaPasses> {
  const reader = readOnce(read);
  const found = await detailPassOf(reader, request, defaults);
  const channels = await channelsOf(reader, request, defaults.areaEdit);
  const fix = painted(channels.red);
  if (readButEmpty(reader !== undefined && request.mask !== undefined, defaults, channels, found)) {
    throw emptyMaskRefusal();
  }
  const remove: ResolvedRemove | undefined =
    channels.blue === undefined
      ? undefined
      : { prompt: request.remove?.prompt ?? defaults.texts.remove, fix };
  const alone = defaults.areaEdit && remove === undefined && !fix;
  const empty = request.prompt.trim() === '';
  return {
    prompt: empty && defaults.areaEdit ? defaults.texts.edit : request.prompt,
    detail: found !== undefined && alone ? { ...found, alone: true } : found,
    remove,
    feather: feathersOf(channels),
  };
}
