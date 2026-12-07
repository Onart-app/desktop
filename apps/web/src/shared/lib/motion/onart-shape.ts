import { INTRO_GEOMETRY } from './onart-timeline.ts';

type Pt = readonly [number, number];

interface Segment {
  readonly cmd: 'C' | 'L';
  readonly pts: readonly Pt[];
}

interface Subpath {
  readonly start: Pt;
  readonly segs: Segment[];
}

const G = INTRO_GEOMETRY;

/** The numbers of one command's arguments (exponents read: `5.126e-05`). */
function valuesOf(args: string): number[] {
  return (args.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number);
}

/** The segments a `C` (six numbers each) or `L` (two each) command draws; a command may repeat its arguments. */
function segmentsOf(cmd: 'C' | 'L', values: readonly number[]): Segment[] {
  const size = cmd === 'C' ? 6 : 2;
  if (values.length === 0 || values.length % size !== 0) {
    throw new Error(`the O's path has ${String(values.length)} numbers for «${cmd}»`);
  }
  const segs: Segment[] = [];
  for (let from = 0; from < values.length; from += size) {
    const pts: Pt[] = [];
    for (let k = from; k < from + size; k += 2) {
      pts.push([values[k] ?? NaN, values[k + 1] ?? NaN]);
    }
    segs.push({ cmd, pts });
  }
  return segs;
}

/** A subpath that starts at the first pair of `values`; further pairs would be lines. */
function startSubpath(values: readonly number[]): Subpath {
  return {
    start: [values[0] ?? NaN, values[1] ?? NaN],
    segs: values.length > 2 ? segmentsOf('L', values.slice(2)) : [],
  };
}

/** Adds the segments of a `C` / `L` command to the subpath it continues. */
function draw(current: Subpath | undefined, cmd: string, values: readonly number[]): void {
  if (current === undefined || (cmd !== 'C' && cmd !== 'L')) {
    throw new Error(`the O's path has an unexpected command «${cmd}»`);
  }
  current.segs.push(...segmentsOf(cmd, values));
}

/** Splits an absolute `M` / `C` / `L` / `Z` path (the master O's) into subpaths of segments. */
function parse(d: string): Subpath[] {
  const subs: Subpath[] = [];
  let current: Subpath | undefined;
  for (const [, cmd = '', args = ''] of d.matchAll(/([MCLZ])([^MCLZ]*)/g)) {
    const values = valuesOf(args);
    if (cmd === 'M') {
      current = startSubpath(values);
      subs.push(current);
    } else if (cmd === 'Z') {
      current = undefined;
    } else {
      draw(current, cmd, values);
    }
  }
  return subs;
}

/** Rounds to four decimals, as the master's own numbers are. */
export function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}
const f4 = (value: number): string => round4(value).toString();

/** The two drawn parts of the intro that depend on the master's O: the body at a width and the knob at a place. */
export interface IntroShape {
  /**
   * The body at width `w` (height 36): corner radius `min(w / 2, 18)`, each corner the master's own quarter scaled
   * uniformly by `r / 18` (a width change is a change of shape, never `scaleX`), straight sides carrying the rest. At
   * `w = 36` it is the master's outer contour.
   */
  bodyPath: (w: number) => string;
  /** The knob (the master's counter, its own curves): left edge at `x`, uniform scale `k` from the middle of that edge. */
  knobPath: (x: number, k: number) => string;
}

/** Splits the master O's path (`d`, even-odd, two subpaths: the outer contour and the counter) into the intro's two shapes. */
export function createIntroShape(oPath: string): IntroShape {
  const [outer, inner] = parse(oPath);
  if (outer === undefined || inner === undefined) {
    throw new Error('the master O has no outer contour and counter');
  }
  // The outer contour starts at (18, 36) and runs bottom-left, top-left, top-right, bottom-right. Each quarter is kept
  // with its own origin (the box corner it rounds), so it can be scaled uniformly by r / 18.
  const cornerEnds: readonly Pt[] = [
    [0, 18],
    [18, 0],
    [36, 18],
    [18, 36],
  ];
  const cornerOrigins: readonly Pt[] = [
    [0, 36],
    [0, 0],
    [36, 0],
    [36, 36],
  ];
  const corners: Segment[][] = [[], [], [], []];
  let quarter = 0;
  for (const seg of outer.segs) {
    corners[quarter]?.push(seg);
    const end = seg.pts.at(-1);
    const target = cornerEnds[quarter];
    if (
      quarter < 3 &&
      end !== undefined &&
      target !== undefined &&
      Math.abs(end[0] - target[0]) < 1e-9 &&
      Math.abs(end[1] - target[1]) < 1e-9
    ) {
      quarter++;
    }
  }

  const bodyPath = (w: number): string => {
    const r = Math.min(w / 2, 18);
    const s = r / 18;
    const H = G.height;
    const origins: readonly Pt[] = [
      [0, H],
      [0, 0],
      [w, 0],
      [w, H],
    ];
    let d = `M${f4(r)} ${f4(H)}`;
    for (let q = 0; q < 4; q++) {
      if (q === 1) {
        d += `L0 ${f4(r)}`;
      }
      if (q === 2) {
        d += `L${f4(w - r)} 0`;
      }
      if (q === 3) {
        d += `L${f4(w)} ${f4(H - r)}`;
      }
      const mo = cornerOrigins[q] ?? [0, 0];
      const bo = origins[q] ?? [0, 0];
      for (const seg of corners[q] ?? []) {
        d +=
          seg.cmd +
          seg.pts
            .map((p) => `${f4(bo[0] + (p[0] - mo[0]) * s)} ${f4(bo[1] + (p[1] - mo[1]) * s)}`)
            .join(' ');
      }
    }
    return `${d}Z`;
  };

  const knobPath = (x: number, k: number): string => {
    const pt = (p: Pt): string => `${f4(x + (p[0] - G.pad) * k)} ${f4(18 + (p[1] - 18) * k)}`;
    let d = `M${pt(inner.start)}`;
    for (const seg of inner.segs) {
      d += seg.cmd + seg.pts.map(pt).join(' ');
    }
    return `${d}Z`;
  };

  return { bodyPath, knobPath };
}
