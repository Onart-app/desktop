import { byKind, kindOf, MASK_KINDS } from './mask-ops.ts';

import type { Size } from '../c-image-stage/zoom.ts';
import type { MaskKind, Stroke } from './mask-ops.ts';
import type { MaskSurface, MaskSurfaces } from './mask-surface.ts';

/** A surface that records instead of drawing (the test double of `MaskSurface`, since happy-dom has no canvas). */
export interface FakeSurface extends MaskSurface {
  /** The frame size it was made for. */
  readonly frame: Size;
  /** What is painted, in order: a token per brush stroke (`brush:16@10,20 …`, `detail/` or `remove/` before one of those kinds), `draft:<src>` for a loaded mask. An eraser stroke takes the last token away. */
  readonly painted: readonly string[];
  /** Every call, in order (`clear`, `stroke:brush:16:3`, `retag:10,20>detail`, `paint`, `trace:<step>@<box>`, `load:<src>`, `render:<scale>`, `png`). */
  readonly calls: readonly string[];
  /** Every box the empty check read, in order (`<x>,<y>,<width>,<height>`). */
  readonly reads: readonly string[];
}

/** The prefix a kind's tokens carry in `FakeSurface.painted`: none for the edit kind. */
const prefixOf = (kind: MaskKind): string => (kind === 'edit' ? '' : `${kind}/`);

/** The token of a brush stroke in `FakeSurface.painted`. */
export const strokeToken = (stroke: Stroke): string =>
  `${prefixOf(kindOf(stroke))}${stroke.tool}:${String(stroke.size)}@${stroke.points.map((at) => `${String(at.x)},${String(at.y)}`).join(' ')}`;

/** The kind a token of `FakeSurface.painted` stands for. */
const kindOfToken = (token: string): MaskKind =>
  MASK_KINDS.find((kind) => kind !== 'edit' && token.startsWith(prefixOf(kind))) ?? 'edit';

/** Makes a fake surface for a frame of `frame`'s size; the fake has no geometry, so the area under any point is every token of the newest one's kind. */
function fakeSurface(frame: Size): FakeSurface {
  let painted: string[] = [];
  const calls: string[] = [];
  const reads: string[] = [];
  const holds = (kind?: MaskKind): boolean =>
    painted.some((token) => kind === undefined || kindOfToken(token) === kind);
  return {
    frame,
    get painted() {
      return painted;
    },
    calls,
    reads,
    clear: () => {
      calls.push('clear');
      painted = [];
    },
    stroke: (stroke) => {
      calls.push(`stroke:${stroke.tool}:${String(stroke.size)}:${String(stroke.points.length)}`);
      if (stroke.tool === 'brush') {
        painted.push(strokeToken(stroke));
      } else {
        painted.pop();
      }
    },
    kindAt: () => {
      const newest = painted.at(-1);
      return newest === undefined ? undefined : kindOfToken(newest);
    },
    retag: (at, to) => {
      calls.push(`retag:${String(at.x)},${String(at.y)}>${to}`);
      const taken = kindOfToken(painted.at(-1) ?? '');
      painted = painted.map((token) =>
        kindOfToken(token) === taken
          ? `${prefixOf(to)}${token.slice(prefixOf(kindOfToken(token)).length)}`
          : token,
      );
    },
    paint: (from) => {
      calls.push('paint');
      painted.push(...(from as FakeSurface).painted);
    },
    load: (src) => {
      calls.push(`load:${src}`);
      painted = [`draft:${src}`];
      return Promise.resolve(true);
    },
    isEmpty: (box, kind) => {
      reads.push([box.x, box.y, box.width, box.height].join(','));
      return !holds(kind);
    },
    trace: (box, step, kind) => {
      calls.push(
        `trace:${String(step)}@${[box.x, box.y, box.width, box.height].join(',')}${kind === 'detail' || kind === 'remove' ? `:${kind}` : ''}`,
      );
      return holds(kind) ? `M${String(box.x)} ${String(box.y)}Z` : '';
    },
    areas: () => byKind((kind) => painted.filter((token) => kindOfToken(token) === kind).length),
    png: () => {
      calls.push('png');
      return Promise.resolve(new Blob([painted.join(';')], { type: 'image/png' }));
    },
    render: (scale) => {
      calls.push(`render:${String(scale)}`);
    },
  };
}

/** A seam of fakes; `made` lists the surfaces in the order they were asked for (the screen one first). */
export function fakeSurfaces(): MaskSurfaces & { readonly made: readonly FakeSurface[] } {
  const made: FakeSurface[] = [];
  return {
    made,
    create: (frame) => {
      const one = fakeSurface(frame);
      made.push(one);
      return one;
    },
  };
}
