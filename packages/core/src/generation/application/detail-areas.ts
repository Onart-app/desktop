import { AppError, AREA_CHANNELS, DETAIL_SMALL_SIDE, DETAIL_STRENGTH } from '@onart/contracts';

import { detailBoxes } from '../domain/detail-boxes.ts';

import type {
  AreaChannel,
  DetailBounds,
  DetailBox,
  DetailRequest,
  GenerationRequest,
  ImageRef,
  ResolvedDetail,
} from '@onart/contracts';
import type { ChannelPixels } from '../domain/detail-boxes.ts';

/**
 * Reads one colour channel of a mask picture (a frame's or an upload's): infra decodes it, core never touches a picture's pixels.
 * @throws {AppError} `NOT_FOUND` when the picture is gone, `INTERNAL` when it cannot be decoded.
 */
export type ReadMaskChannel = (ref: ImageRef, channel: AreaChannel) => Promise<ChannelPixels>;

const sameBounds = (a: DetailBounds, b: DetailBounds): boolean =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

/**
 * Gives each box the text it is redrawn from: its own entry of `detail.areas` (the entry whose `bounds` equal the area's own
 * bounds, never its place in the list), else `detail.prompt`, else `fallback` (the detail kind's default text). A box with none keeps
 * no `prompt` key.
 * @throws {AppError} `INVALID_INPUT` with `details.reason` `detail-area-missed` (and the entry's `index`) when an entry's bounds equal
 * no area's; `detail-area-twice` (and the second entry's `index`) when two entries name one area.
 */
function withPrompts(
  boxes: readonly DetailBox[],
  detail: DetailRequest,
  fallback: string | undefined,
): DetailBox[] {
  const own = new Map<number, string>();
  (detail.areas ?? []).forEach((entry, index) => {
    const at = boxes.findIndex(
      (box) => box.bounds !== undefined && sameBounds(box.bounds, entry.bounds),
    );
    if (at < 0) {
      throw new AppError(
        'INVALID_INPUT',
        `Detail area text ${String(index + 1)} names no detail area of the mask`,
        { details: { reason: 'detail-area-missed', index } },
      );
    }
    if (own.has(at)) {
      throw new AppError(
        'INVALID_INPUT',
        `Detail area text ${String(index + 1)} names an area that already has one`,
        { details: { reason: 'detail-area-twice', index } },
      );
    }
    own.set(at, entry.prompt);
  });
  return boxes.map((box, at) => {
    const prompt = own.get(at) ?? detail.prompt ?? fallback;
    return prompt === undefined ? box : { ...box, prompt };
  });
}

/**
 * Gives each area whose own short side is under `DETAIL_SMALL_SIDE` the small strength: a small subject redrawn at the default
 * copies its blurred crop. Only for a request that names no strength; an area without `bounds` (never read fresh) is left alone.
 */
const withSmallStrength = (boxes: readonly DetailBox[]): DetailBox[] =>
  boxes.map((box) =>
    box.bounds !== undefined && Math.min(box.bounds.width, box.bounds.height) < DETAIL_SMALL_SIDE
      ? { ...box, strength: DETAIL_STRENGTH.small }
      : box,
  );

/**
 * The detail pass a request asks for: the box of each connected area of the mask's green channel, the text each area is redrawn
 * from and the strength (the request's, else the default, else for a small area the small one). Nothing for a request with no `detail`. An area's text is its own entry
 * of `detail.areas` (matched by the area's own bounds), else `detail.prompt`, else `fallback`, the detail kind's default text, never
 * the frame's own prompt; with no `fallback` an area with neither has none (a read of the boxes alone).
 * @throws {AppError} `INTERNAL` when the studio has no reader for masks; `INVALID_INPUT` with `details.reason` `detail-empty` when the
 * mask holds no detail area, `detail-area-missed` or `detail-area-twice` when `detail.areas` does not fit the areas.
 */
export async function detailOf(
  read: ReadMaskChannel | undefined,
  request: Pick<GenerationRequest, 'detail' | 'mask'>,
  fallback?: string,
): Promise<ResolvedDetail | undefined> {
  if (request.detail === undefined) {
    return undefined;
  }
  if (read === undefined || request.mask === undefined) {
    throw new AppError('INTERNAL', 'Detail areas cannot be read: the studio has no mask reader');
  }
  const boxes = detailBoxes(await read(request.mask, AREA_CHANNELS.detail));
  if (boxes.length === 0) {
    throw new AppError(
      'INVALID_INPUT',
      'The mask holds no detail area: paint one in its green channel',
      {
        details: { reason: 'detail-empty' },
      },
    );
  }
  const named = request.detail.strength;
  return {
    strength: named ?? DETAIL_STRENGTH.default,
    boxes: withPrompts(
      named === undefined ? withSmallStrength(boxes) : boxes,
      request.detail,
      fallback,
    ),
  };
}
