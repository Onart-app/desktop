// What the first-run window's left page draws at a moment: where each wallpaper stands on the page and through the O. A pure function of
// the postcard's frame, the page's box and the sway; the component only writes it down.
import type { PostcardFrame, Sway } from '../../../../shared/lib/index.ts';

/** The O's own square, units of its path. */
const O_UNITS = 36;
/** The O's middle, in its own units. */
const O_MIDDLE = O_UNITS / 2;
/** Where a growing picture starts, as a share of the O's outer contour (`postcardFrame`'s grow runs from here to 1). */
const GROW_FROM = 0.6;
/** A wallpaper's size on the page at the start of its stay, then it eases down to {@link ZOOM_END}: a slow zoom out, so a still frame never stands still. */
const ZOOM_START = 1.08;
const ZOOM_END = 1.02;
/** The page's picture never goes below this, so no edge of it shows however it sways. */
const ZOOM_FLOOR = 1.04;
/** The picture in the O is this much nearer than the page's: a lens. */
const LENS = 1.1;
/** How far the sway moves the O's picture, and the page's against it, px. */
const SWAY_LENS = 14;
const SWAY_PAGE = -8;
/** The page's reveal passes the corners by this much. */
const PAST_CORNERS = 1.04;

/** The page's box and the O's size in it, px. */
export interface WallBox {
  readonly width: number;
  readonly height: number;
  /** The O's side. */
  readonly mark: number;
}

/** One wallpaper as it stands now. */
export interface WallLayerView {
  /** Its place in the list of wallpapers. */
  readonly index: number;
  /** Where the page's blurred copy stands (an SVG transform). */
  readonly page: string;
  /** Where the sharp picture in the O stands. */
  readonly lens: string;
  /** The shape the page's copy is revealed in while it grows, else null. */
  readonly pageClip: string | null;
  /** The shape the O's picture is revealed in while it grows, else null. */
  readonly lensClip: string | null;
}

/** What the left page draws. */
export interface WallView {
  /** The O's own place on the page (its path's transform). */
  readonly mark: string;
  /** The layers bottom up. */
  readonly layers: readonly WallLayerView[];
}

const round3 = (value: number): number => Math.round(value * 1000) / 1000;
const about = (scale: number, x: number, y: number): string =>
  `translate(${String(round3(x))} ${String(round3(y))}) scale(${String(round3(scale))}) translate(${String(-round3(x))} ${String(-round3(y))})`;
const shift = (x: number, y: number): string =>
  `translate(${String(round3(x))} ${String(round3(y))})`;

/** The view at one moment. */
export function wallView(frame: PostcardFrame, box: WallBox, sway: Sway): WallView {
  const cx = box.width / 2;
  const cy = box.height / 2;
  const mark = `translate(${String(round3(cx - box.mark / 2))} ${String(round3(cy - box.mark / 2))}) scale(${String(round3(box.mark / O_UNITS))})`;
  // how far the O's outer contour must grow to pass the page's corners
  const reach = (Math.hypot(box.width, box.height) / box.mark) * PAST_CORNERS;
  const range = 1 - GROW_FROM;
  return {
    mark,
    layers: frame.layers.map((layer) => {
      const zoom = Math.max(
        ZOOM_FLOOR,
        (1 + (layer.scale - 1) * 0.5) * (ZOOM_START - (ZOOM_START - ZOOM_END) * layer.drift),
      );
      const page = `${shift(sway.x * SWAY_PAGE, sway.y * SWAY_PAGE)} ${about(zoom, cx, cy)}`;
      const growing = layer.grow !== 1;
      // the page's reveal starts from the O's middle (the counter shows the page, so a start at its edge would pop the new picture into it)
      const pageGrow = Math.max(0, ((layer.grow - GROW_FROM) / range) * reach);
      return {
        index: layer.index,
        page,
        lens: `${shift(sway.x * SWAY_LENS, sway.y * SWAY_LENS)} ${about(LENS, cx, cy)} ${about(zoom, cx, cy)}`,
        pageClip: growing ? `${mark} ${about(pageGrow, O_MIDDLE, O_MIDDLE)}` : null,
        lensClip: growing ? `${mark} ${about(layer.grow, O_MIDDLE, O_MIDDLE)}` : null,
      };
    }),
  };
}
