import { byKind, joinBoxes, kindOf, MASK_KINDS, strokeBox } from './mask-ops.ts';
import {
  countAreas,
  detailFromMaskPixels,
  fromMaskPixels,
  isUnpainted,
  moveArea,
  removeFromMaskPixels,
  toMaskPixels,
} from './mask-pixels.ts';
import { traceContour } from './mask-trace.ts';

import type { Point, Size } from '../c-image-stage/zoom.ts';
import type { MaskKind, PixelBox, Stroke } from './mask-ops.ts';
import type { MaskSurface, MaskSurfaces } from './mask-surface.ts';

/** The side of the stripe tile in its own px: two bands along x. The tile is drawn once and scaled to the screen's bands. */
const TILE = 64;
/** The CSS angle the tile's own bands lie at (light where x + y is in the first half of the tile): the pattern turns by the rest. */
const TILE_ANGLE = 135;

/** The two bands of a kind's stripes and how opaque the kind's area is drawn. */
interface Tones {
  readonly light: string;
  readonly dark: string;
  /** How much of the area shows through (1 where the colours carry their own alpha). */
  readonly alpha: number;
}

/** The stripes of the painted area, as the stylesheet's `+mask-stripes` states them in custom properties. */
interface Stripes {
  /** One band's width across the stripe, in CSS px (a full period is two bands). */
  readonly band: number;
  /** The stripes' angle as CSS writes a gradient's, in degrees. */
  readonly angle: number;
  /** Each kind's own colours. */
  readonly tones: Readonly<Record<MaskKind, Tones>>;
}

/** The colours of `kind`'s custom properties of `style`, or `undefined` where one is missing. */
function tonesOf(style: CSSStyleDeclaration, kind: MaskKind, alpha: number): Tones | undefined {
  const light = style.getPropertyValue(`--mask-${kind}-light`).trim();
  const dark = style.getPropertyValue(`--mask-${kind}-dark`).trim();
  return light !== '' && dark !== '' ? { light, dark, alpha } : undefined;
}

/** Reads the stripes off the element that wears `+mask-stripes` (`undefined` where no stylesheet is loaded). */
function stripesOf(probe: Element): Stripes | undefined {
  const style = getComputedStyle(probe);
  const band = Number.parseFloat(style.getPropertyValue('--mask-stripe-band'));
  // the token is in degrees (`135deg`)
  const angle = Number.parseFloat(style.getPropertyValue('--mask-stripe-angle'));
  const alpha = Number.parseFloat(style.getPropertyValue('--mask-stripe-alpha'));
  const { remove, edit, detail } = byKind((kind) => tonesOf(style, kind, alpha));
  if (
    !Number.isFinite(band) ||
    band <= 0 ||
    !Number.isFinite(angle) ||
    !Number.isFinite(alpha) ||
    remove === undefined ||
    edit === undefined ||
    detail === undefined
  ) {
    return undefined;
  }
  return { band, angle, tones: { remove, edit, detail } };
}

/** A `TILE` square of two diagonal bands at `TILE_ANGLE` that repeats without a seam: light where x + y is in the first half, dark in the second. */
function stripeTile({ light, dark }: Tones): HTMLCanvasElement {
  const side = TILE;
  const band = side / 2;
  const tile = document.createElement('canvas');
  tile.width = side;
  tile.height = side;
  const context = tile.getContext('2d');
  if (context === null) {
    return tile;
  }
  context.fillStyle = light;
  context.fillRect(0, 0, side, side);
  context.fillStyle = dark;
  // x + y in [band, 2 band) and [3 band, 4 band): the two dark bands of a square tile
  context.beginPath();
  context.moveTo(band, 0);
  context.lineTo(side, 0);
  context.lineTo(0, side);
  context.lineTo(0, band);
  context.closePath();
  context.moveTo(side, band);
  context.lineTo(side, side);
  context.lineTo(band, side);
  context.closePath();
  context.fill();
  return tile;
}

/** What a kind's area is filled with on the screen: its stripes and how much of the area shows through. */
interface Fill {
  readonly pattern: CanvasPattern;
  readonly alpha: number;
}

/** A canvas of the frame's size with its 2D context: where one kind's area is drawn as white alpha. */
interface Plane {
  readonly canvas: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D | null;
}

function planeOf(frame: Size): Plane {
  const canvas = document.createElement('canvas');
  canvas.width = frame.width;
  canvas.height = frame.height;
  return { canvas, context: canvas.getContext('2d') };
}

/** Draws `stroke` on `context` as `operation` says: `source-over` adds white, `destination-out` takes it away. */
function mark(
  context: CanvasRenderingContext2D | null,
  { size, points }: Stroke,
  operation: GlobalCompositeOperation,
): void {
  const [first, ...rest] = points;
  if (context === null || first === undefined) {
    return;
  }
  context.save();
  context.globalCompositeOperation = operation;
  context.fillStyle = 'white';
  context.strokeStyle = 'white';
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.lineWidth = size;
  if (rest.length === 0) {
    context.beginPath();
    context.arc(first.x, first.y, size / 2, 0, 2 * Math.PI);
    context.fill();
  } else {
    context.beginPath();
    context.moveTo(first.x, first.y);
    rest.forEach((at) => {
      context.lineTo(at.x, at.y);
    });
    context.stroke();
  }
  context.restore();
}

/**
 * The surface on canvases: one hidden `plane` per kind (the painted area as white alpha, the truth for the export) and, on screen, `screen` (the
 * areas as stripes, each kind in its own colours).
 */
class CanvasSurface implements MaskSurface {
  private readonly planes: Readonly<Record<MaskKind, Plane>>;
  /** The scratch canvas every readback goes through (`readBox`), made on first use. */
  private reader: HTMLCanvasElement | undefined;
  /** The scratch the screen draws one kind on before it is laid over the other, made on first use. */
  private layer: HTMLCanvasElement | undefined;
  private readonly tiles: Partial<
    Record<MaskKind, { source: HTMLCanvasElement; colours: string }>
  > = {};
  /** Where the planes changed since the screen was last drawn: `render` redraws only this box (the whole frame after a clear, a load or a new zoom). */
  private dirty: PixelBox | undefined;
  /** The zoom the screen was last drawn at: the stripes' scale follows it, so a new one redraws everything. */
  private drawnAt: number | undefined;

  private readonly frame: Size;
  private readonly screen: HTMLCanvasElement | undefined;

  constructor(frame: Size, screen: HTMLCanvasElement | undefined) {
    this.frame = frame;
    this.screen = screen;
    this.planes = byKind(() => planeOf(frame));
    if (screen !== undefined) {
      screen.width = frame.width;
      screen.height = frame.height;
    }
    this.dirty = this.whole();
  }

  /** The whole frame as a box. */
  private whole(): PixelBox {
    return { x: 0, y: 0, ...this.frame };
  }

  clear(): void {
    MASK_KINDS.forEach((kind) => {
      this.planes[kind].context?.clearRect(0, 0, this.frame.width, this.frame.height);
    });
    this.dirty = this.whole();
  }

  stroke(stroke: Stroke): void {
    const kind = kindOf(stroke);
    MASK_KINDS.forEach((one) => {
      mark(
        this.planes[one].context,
        stroke,
        stroke.tool === 'brush' && one === kind ? 'source-over' : 'destination-out',
      );
    });
    this.dirty = joinBoxes(this.dirty, strokeBox(stroke, this.frame));
  }

  kindAt(at: Point): MaskKind | undefined {
    const x = Math.floor(at.x);
    const y = Math.floor(at.y);
    if (x < 0 || y < 0 || x >= this.frame.width || y >= this.frame.height) {
      return undefined;
    }
    const alphas = MASK_KINDS.map((kind) => ({
      kind,
      alpha: this.readBox({ x, y, width: 1, height: 1 }, kind)?.data[3] ?? 0,
    })).filter((one) => one.alpha > 0);
    return alphas.sort((a, b) => b.alpha - a.alpha)[0]?.kind;
  }

  retag(at: Point, to: MaskKind): void {
    const from = this.kindAt(at);
    const source = from === undefined ? undefined : this.planes[from].context;
    const target = this.planes[to].context;
    const taken = from === undefined || from === to ? undefined : this.readBox(this.whole(), from);
    if (taken === undefined || source === null || source === undefined || target === null) {
      return;
    }
    const kept = this.readBox(this.whole(), to);
    if (kept === undefined) {
      return;
    }
    // the area keeps its pixels: each one's alpha moves from the plane of its old kind to the plane of the new one
    moveArea(taken.data, kept.data, this.frame.width, at);
    source.putImageData(taken, 0, 0);
    target.putImageData(kept, 0, 0);
    this.dirty = this.whole();
  }

  paint(from: MaskSurface): void {
    if (from instanceof CanvasSurface) {
      MASK_KINDS.forEach((kind) => {
        this.planes[kind].context?.drawImage(from.planes[kind].canvas, 0, 0);
      });
      this.dirty = this.whole();
    }
  }

  async load(src: string): Promise<boolean> {
    const { edit, detail, remove } = this.planes;
    if (edit.context === null || detail.context === null || remove.context === null) {
      return false;
    }
    const image = new Image();
    image.src = src;
    try {
      await image.decode();
    } catch {
      // an unreadable or missing mask: the layer starts empty, there is nothing else to tell
      return false;
    }
    const scratch = document.createElement('canvas');
    scratch.width = this.frame.width;
    scratch.height = this.frame.height;
    const draw = scratch.getContext('2d', { willReadFrequently: true });
    if (draw === null) {
      return false;
    }
    draw.drawImage(image, 0, 0, this.frame.width, this.frame.height);
    const pixels = draw.getImageData(0, 0, this.frame.width, this.frame.height);
    // the detail and remove areas are read first: reading the edit ones rewrites the pixels
    const others = [
      { plane: detail, areas: detailFromMaskPixels(pixels.data) },
      { plane: remove, areas: removeFromMaskPixels(pixels.data) },
    ];
    fromMaskPixels(pixels.data);
    edit.context.putImageData(pixels, 0, 0);
    others.forEach(({ plane, areas }) => {
      if (areas === undefined) {
        plane.context?.clearRect(0, 0, this.frame.width, this.frame.height);
      } else {
        plane.context?.putImageData(
          new ImageData(areas, this.frame.width, this.frame.height),
          0,
          0,
        );
      }
    });
    this.dirty = this.whole();
    return true;
  }

  /**
   * The one reader of the planes: the box of `kind`'s plane (of both without a kind) is drawn onto a scratch canvas made for readbacks and
   * read there. A `getImageData` on a drawing canvas itself (a second one) makes Chrome warn and move it off the GPU, which would slow every
   * later stroke. `undefined` where there is no 2D context. The scratch is reused, and resized only when the box changes size.
   */
  private readBox({ x, y, width, height }: PixelBox, kind?: MaskKind): ImageData | undefined {
    this.reader ??= document.createElement('canvas');
    const { reader } = this;
    if (reader.width !== width || reader.height !== height) {
      reader.width = width;
      reader.height = height;
    }
    const scratch = reader.getContext('2d', { willReadFrequently: true });
    if (scratch === null) {
      return undefined;
    }
    scratch.clearRect(0, 0, width, height);
    (kind === undefined ? MASK_KINDS : [kind]).forEach((one) => {
      scratch.drawImage(this.planes[one].canvas, x, y, width, height, 0, 0, width, height);
    });
    return scratch.getImageData(0, 0, width, height);
  }

  isEmpty(box: PixelBox, kind?: MaskKind): boolean {
    const pixels = this.readBox(box, kind);
    return pixels === undefined || isUnpainted(pixels.data);
  }

  trace(box: PixelBox, step: number, kind?: MaskKind): string {
    const pixels = this.readBox(box, kind);
    return pixels === undefined
      ? ''
      : traceContour(pixels.data, box.width, box.height, { x: box.x, y: box.y, step });
  }

  areas(): Readonly<Record<MaskKind, number>> {
    const count = (kind: MaskKind): number => {
      const pixels = this.readBox(this.whole(), kind);
      return pixels === undefined ? 0 : countAreas(pixels.data, this.frame.width);
    };
    return byKind(count);
  }

  png(): Promise<Blob | undefined> {
    const edit = this.readBox(this.whole(), 'edit');
    const detail = this.readBox(this.whole(), 'detail');
    const remove = this.readBox(this.whole(), 'remove');
    const paper = this.reader?.getContext('2d', { willReadFrequently: true });
    if (
      edit === undefined ||
      detail === undefined ||
      remove === undefined ||
      paper === null ||
      paper === undefined ||
      this.reader === undefined
    ) {
      return Promise.resolve(undefined);
    }
    toMaskPixels(edit.data, {
      ...(isUnpainted(detail.data) ? {} : { detail: detail.data }),
      ...(isUnpainted(remove.data) ? {} : { remove: remove.data }),
    });
    paper.putImageData(edit, 0, 0);
    const { reader } = this;
    return new Promise((resolve) => {
      reader.toBlob((blob) => {
        resolve(blob ?? undefined);
      }, 'image/png');
    });
  }

  render(scale: number): void {
    const { screen } = this;
    const draw = screen?.getContext('2d');
    if (screen === undefined || draw === null || draw === undefined) {
      return;
    }
    const box = scale === this.drawnAt ? this.dirty : this.whole();
    this.dirty = undefined;
    this.drawnAt = scale;
    if (box === undefined) {
      return;
    }
    // only the box is touched: a stroke at a time costs its own size, not the frame's
    draw.save();
    draw.beginPath();
    draw.rect(box.x, box.y, box.width, box.height);
    draw.clip();
    draw.clearRect(box.x, box.y, box.width, box.height);
    const stripes = stripesOf(screen);
    MASK_KINDS.forEach((kind) => {
      const fill = stripes === undefined ? undefined : this.fillOf(draw, kind, scale, stripes);
      this.drawKind(draw, kind, box, fill);
    });
    draw.restore();
  }

  /** Lays one kind's area over the screen inside `box`, as stripes in its colours (plain white where no stylesheet is loaded). */
  private drawKind(
    draw: CanvasRenderingContext2D,
    kind: MaskKind,
    box: PixelBox,
    fill: Fill | undefined,
  ): void {
    this.layer ??= document.createElement('canvas');
    const { layer } = this;
    if (layer.width !== this.frame.width || layer.height !== this.frame.height) {
      layer.width = this.frame.width;
      layer.height = this.frame.height;
    }
    const paint = layer.getContext('2d');
    if (paint === null) {
      return;
    }
    paint.save();
    paint.clearRect(box.x, box.y, box.width, box.height);
    paint.drawImage(
      this.planes[kind].canvas,
      box.x,
      box.y,
      box.width,
      box.height,
      box.x,
      box.y,
      box.width,
      box.height,
    );
    if (fill !== undefined) {
      paint.globalCompositeOperation = 'source-in';
      paint.globalAlpha = fill.alpha;
      paint.fillStyle = fill.pattern;
      paint.fillRect(box.x, box.y, box.width, box.height);
    }
    paint.restore();
    draw.drawImage(layer, box.x, box.y, box.width, box.height, box.x, box.y, box.width, box.height);
  }

  /** The stripes of `kind` for the screen at `scale` (`undefined` without a zoom). */
  private fillOf(
    draw: CanvasRenderingContext2D,
    kind: MaskKind,
    scale: number,
    stripes: Stripes,
  ): Fill | undefined {
    if (scale <= 0) {
      return undefined;
    }
    const tones = stripes.tones[kind];
    const colours = `${tones.light}/${tones.dark}`;
    let tile = this.tiles[kind];
    if (tile?.colours !== colours) {
      tile = { source: stripeTile(tones), colours };
      this.tiles[kind] = tile;
    }
    const pattern = draw.createPattern(tile.source, 'repeat');
    // the bands are the same width on the screen at any zoom (a frame px is `scale` CSS px); the tile's period along x is two bands'
    // width across the stripe times √2; it turns from the tile's own angle to the token's (both measured clockwise)
    pattern?.setTransform(
      new DOMMatrix()
        .rotate(stripes.angle - TILE_ANGLE)
        .scale((2 * Math.SQRT2 * stripes.band) / TILE / scale),
    );
    return pattern === null ? undefined : { pattern, alpha: tones.alpha };
  }
}

/** The surfaces that draw on real canvases. */
export const canvasSurfaces: MaskSurfaces = {
  create: (frame, canvas) => new CanvasSurface(frame, canvas),
};
