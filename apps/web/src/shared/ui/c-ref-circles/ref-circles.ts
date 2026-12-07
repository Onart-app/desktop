import { shortcutOf } from '../../lib/index.ts';
import type { Keycaps } from '../../lib/index.ts';

/** The two stacks of a `c-ref-circles` row: the base with its mask, then the references. */
export type CircleStack = 'base' | 'refs';

/** One circle of a `c-ref-circles` row, as the host describes it. */
export interface RefCircleItem {
  /** Unique within the row; `pick` and `remove` report it. */
  key: string;
  /** The picture's URL; absent (or empty) for an image the studio serves no picture of: the circle then draws the image icon (the mask: its half-white, half-black glyph). */
  src?: string | undefined;
  /** The tooltip, the lines split by `\n` («База», the file's name, what a click does); its first line is the circle's name. */
  hint: string;
  /** The circle is the base of the frame: it stands first, in the base stack, and its outline is white. */
  base?: boolean | undefined;
  /**
   * The circle is the base's painted area: a black-and-white circle in the base stack, overlapping the base. Its `src` is the mask's own picture
   * (when this page made it), else the half-white, half-black glyph. It is never dragged and never a drop target.
   */
  mask?: boolean | undefined;
  /** A plain circle: nothing to open (an uploaded file in the viewer), so a press does nothing; no button unless it can be removed (then a focus stop for Delete). */
  plain?: boolean | undefined;
  /** Dimmed: the picked mode does not use this image. */
  muted?: boolean | undefined;
  /** The frame is in the trash or erased: no picture, the image icon dimmed, nothing to open (`circleLook`). */
  gone?: boolean | undefined;
  /** Overrides the row's `removable` for this circle (`false`: no badge, no Delete). */
  removable?: boolean | undefined;
  /** What the badge's press does, for this circle (its tooltip and name); by default «<first line of the hint>: Прибрати». */
  removeLabel?: string | undefined;
  /** The keys the tooltip shows beside the hint (the viewer's versions: the keys that step along the history). */
  kbd?: Keycaps | undefined;
  /**
   * The viewer's versions: the card's main wears the near-white ring (`'main'`), the open one that is not the main a
   * quieter ring that stays above its neighbours (`'open'`).
   */
  mark?: 'main' | 'open' | undefined;
  /**
   * A work in progress: the share done, 0 to 1, drawn as a 4 px arc in the ring's place; `null` draws none.
   */
  progress?: number | null | undefined;
  /** The circle breathes (its picture has not come yet). */
  pulse?: boolean | undefined;
  /**
   * A version being drawn, as the history shows the card's own request: the share done, 0 to 1. The picture fills from the bottom up to
   * it, a darker veil above the level, and its percent stands in the centre; no arc, no ring.
   */
  fill?: number | undefined;
  /** A seed of the request that waits: no picture, the queue icon in the centre and this place («3/4») at the bottom. */
  queued?: string | undefined;
}

/** A circle placed in a stack: its outline is the white of the base (or of the card's main) or the colour of the surface under the stack. */
export interface PlacedCircle extends RefCircleItem {
  ring: 'base' | 'open' | 'surface';
  stack: CircleStack;
  /** Never dragged and never a drop target (the mask). */
  fixed: boolean;
}

/** The stack a circle belongs to: the base and its mask are the base stack, every other circle the references'. */
const stackOf = (item: Pick<RefCircleItem, 'base' | 'mask'>): CircleStack =>
  item.base === true || item.mask === true ? 'base' : 'refs';

/** The ring of a circle: a card's main is lit (near-white), the open version quieter, the rest, the base too, the surface's colour. */
function ringOf(item: Pick<RefCircleItem, 'mark'>): PlacedCircle['ring'] {
  if (item.mark === 'main') {
    return 'base';
  }
  return item.mark === 'open' ? 'open' : 'surface';
}

/**
 * The circles in the order they are drawn: the base stack first (the base, then its mask over which the base lies), then the references in the order
 * given. Every circle takes the colour of the surface under the stack for its ring.
 */
export function placeCircles(items: readonly RefCircleItem[]): PlacedCircle[] {
  const placed = items.map<PlacedCircle>((item) => ({
    ...item,
    ring: ringOf(item),
    stack: stackOf(item),
    fixed: item.mask === true,
  }));
  return [
    ...placed.filter((item) => item.base === true),
    ...placed.filter((item) => item.stack === 'base' && item.base !== true),
    ...placed.filter((item) => item.stack === 'refs'),
  ];
}

/**
 * How far a sideways scroller must move so that `item` (its ring, `margin` wide, included) lies inside `view`: negative to the left, 0 when it is
 * in sight already, and when it is wider than the view its left edge wins.
 */
export function scrollDelta(
  item: { left: number; right: number },
  view: { left: number; right: number },
  margin: number,
): number {
  if (item.left - margin < view.left) {
    return item.left - margin - view.left;
  }
  return item.right + margin > view.right ? item.right + margin - view.right : 0;
}

/** The circle's accessible name: its tooltip on one line. */
export const circleName = (item: Pick<RefCircleItem, 'hint'>): string =>
  item.hint.replaceAll('\n', ': ');

/** What a circle draws: its picture (none: the image icon or the mask's glyph), whether it is a button, and whether the icon or picture is dimmed. */
export interface CircleLook {
  picture: string | undefined;
  button: boolean;
  dimmed: boolean;
}

/**
 * How a circle looks. A `gone` circle (its frame is in the trash or erased) draws no picture, only the dimmed image icon, and is
 * no button: there is nothing to open. Otherwise the picture is `src` when there is one, a `plain` circle is no button unless it is `removable`
 * (a button Tab reaches and Delete removes by, whose press opens nothing), and a `muted` one is dimmed.
 */
export function circleLook(item: RefCircleItem, removable = false): CircleLook {
  const gone = item.gone === true;
  const src = item.src === undefined || item.src === '' ? undefined : item.src;
  return {
    picture: gone ? undefined : src,
    button: !gone && (item.plain !== true || removable),
    dimmed: gone || item.muted === true,
  };
}

/** Whether circle `item` has a remove badge in a row whose `removable` is `row`. */
export const isRemovable = (item: Pick<RefCircleItem, 'removable'>, row: boolean): boolean =>
  item.removable ?? row;

/** The selector of a circle that takes the remove key (it wears `data-takes-remove` while it can be removed): a window-wide key handler finds it by this. */
const TAKES_REMOVE = '[data-takes-remove]';

/**
 * Whether `event` is the remove key (Delete) on a focused circle that takes it. A handler on the window in the capture phase hears the key
 * before the circle does: it stands down on this one, so the innermost thing acts and the key is not heard twice.
 */
export function circleTakesKey(event: KeyboardEvent): boolean {
  return (
    event.target instanceof Element &&
    event.target.closest(TAKES_REMOVE) !== null &&
    shortcutOf(event, 'chip') === 'generate.chip-remove'
  );
}
