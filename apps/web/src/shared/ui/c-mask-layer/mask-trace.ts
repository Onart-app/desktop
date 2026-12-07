/** The coverage (alpha) at which a pixel counts as painted: the contour runs where it crosses this. */
const THRESHOLD = 128;

/** Where a traced box lies in the frame and how coarsely it is sampled. */
export interface TraceOptions {
  /** The box's left edge in the frame, px. */
  readonly x: number;
  /** The box's top edge in the frame, px. */
  readonly y: number;
  /** Every `step`-th pixel is sampled (1: all of them; 2 is a quarter of the work). */
  readonly step: number;
}

/**
 * The side of a cell a contour crosses, in the order of a cell's corners (top-left 8, top-right 4, bottom-right 2, bottom-left 1):
 * `T`op, `R`ight, `B`ottom, `L`eft. A cell yields up to two pieces of the line; a saddle (5, 10) keeps its painted corners apart.
 */
const PIECES: readonly (readonly (readonly [string, string])[])[] = [
  [],
  [['L', 'B']],
  [['B', 'R']],
  [['L', 'R']],
  [['T', 'R']],
  [
    ['T', 'R'],
    ['L', 'B'],
  ],
  [['T', 'B']],
  [['T', 'L']],
  [['T', 'L']],
  [['T', 'B']],
  [
    ['T', 'L'],
    ['B', 'R'],
  ],
  [['T', 'R']],
  [['L', 'R']],
  [['B', 'R']],
  [['L', 'B']],
  [],
];

/** 1 where a sample counts as painted, else 0. */
function painted(alpha: number | undefined): number {
  return alpha !== undefined && alpha >= THRESHOLD ? 1 : 0;
}

/** The tracer's working state: the padded samples and the line pieces found, joined at their crossings. */
class Tracer {
  /** The samples with a ring of nothing around them, so every contour closes. */
  private readonly field: Uint8Array;
  private readonly width: number;
  private readonly height: number;
  /** Per sample row, the first and last column holding paint (`width` and -1 where none), so the scan skips what is empty. */
  private readonly left: Int32Array;
  private readonly right: Int32Array;
  /** The two neighbours of each crossing on the line (a crossing has exactly two). */
  private readonly first = new Map<number, number>();
  private readonly second = new Map<number, number>();

  private readonly options: TraceOptions;

  constructor(rgba: Uint8ClampedArray, boxWidth: number, boxHeight: number, options: TraceOptions) {
    this.options = options;
    const { step } = options;
    this.width = Math.ceil(boxWidth / step) + 2;
    this.height = Math.ceil(boxHeight / step) + 2;
    this.field = new Uint8Array(this.width * this.height);
    this.left = new Int32Array(this.height).fill(this.width);
    this.right = new Int32Array(this.height).fill(-1);
    for (let row = 0; row < this.height - 2; row += 1) {
      const from = Math.min(row * step, boxHeight - 1) * boxWidth;
      for (let column = 0; column < this.width - 2; column += 1) {
        const alpha = rgba[(from + Math.min(column * step, boxWidth - 1)) * 4 + 3] ?? 0;
        this.field[(row + 1) * this.width + column + 1] = alpha;
        if (alpha >= THRESHOLD) {
          this.left[row + 1] = Math.min(this.left[row + 1] ?? column + 1, column + 1);
          this.right[row + 1] = column + 1;
        }
      }
    }
  }

  /** The crossing on a side of the cell whose top-left corner is the sample at `at`: horizontal edges are even ids, vertical odd. */
  private crossing(at: number, side: string): number {
    switch (side) {
      case 'T':
        return at * 2;
      case 'B':
        return (at + this.width) * 2;
      case 'L':
        return at * 2 + 1;
      default:
        return (at + 1) * 2 + 1;
    }
  }

  private join(one: number, other: number): void {
    for (const [from, to] of [
      [one, other],
      [other, one],
    ] as const) {
      if (this.first.has(from)) {
        this.second.set(from, to);
      } else {
        this.first.set(from, to);
      }
    }
  }

  /** Which corners of the cell whose top-left sample is `at` are painted, as a number from 0 to 15 (`PIECES`' index). */
  private kindAt(at: number): number {
    const { field, width } = this;
    return (
      painted(field[at]) * 8 +
      painted(field[at + 1]) * 4 +
      painted(field[at + width + 1]) * 2 +
      painted(field[at + width])
    );
  }

  /** Finds the pieces of the line cell by cell. */
  scan(): void {
    const { width, height } = this;
    for (let row = 0; row < height - 1; row += 1) {
      // a cell can hold line only where one of its corners is painted: columns beyond the paint of its two rows are skipped
      const first = Math.max(Math.min(this.left[row] ?? width, this.left[row + 1] ?? width) - 1, 0);
      const last = Math.min(Math.max(this.right[row] ?? -1, this.right[row + 1] ?? -1), width - 2);
      for (let column = first; column <= last; column += 1) {
        const at = row * width + column;
        for (const [from, to] of PIECES[this.kindAt(at)] ?? []) {
          this.join(this.crossing(at, from), this.crossing(at, to));
        }
      }
    }
  }

  /** Where a crossing lies in the frame, between the two samples it sits on. */
  private point(id: number): string {
    const { step, x, y } = this.options;
    const vertical = id % 2 === 1;
    const at = (id - (vertical ? 1 : 0)) / 2;
    const column = at % this.width;
    const row = (at - column) / this.width;
    const here = this.field[at] ?? 0;
    const next = this.field[at + (vertical ? this.width : 1)] ?? 0;
    const along =
      here === next ? 0.5 : Math.min(Math.max((THRESHOLD - here) / (next - here), 0), 1);
    const px = (column - 1 + (vertical ? 0 : along)) * step + 0.5 + x;
    const py = (row - 1 + (vertical ? along : 0)) * step + 0.5 + y;
    return `${String(Math.round(px * 10) / 10)} ${String(Math.round(py * 10) / 10)}`;
  }

  /** The line as one closed subpath per loop. */
  path(): string {
    const seen = new Set<number>();
    const loops: string[] = [];
    for (const start of this.first.keys()) {
      if (seen.has(start)) {
        continue;
      }
      const points: string[] = [];
      let before = -1;
      let here = start;
      while (!seen.has(here)) {
        seen.add(here);
        points.push(this.point(here));
        const one = this.first.get(here) ?? -1;
        const other = this.second.get(here) ?? -1;
        const next = one === before ? other : one;
        before = here;
        here = next;
        if (here < 0) {
          break;
        }
      }
      loops.push(`M${points.join('L')}Z`);
    }
    return loops.join('');
  }
}

/**
 * The outline of the painted area as SVG path data in frame px: where the coverage crosses half (marching squares, the crossing
 * placed by the two samples' values), one closed subpath per loop, so a dashed stroke runs round each. `rgba` is a box of
 * `width` × `height` px read off the coverage, `options` says where in the frame it lies; the box edge counts as unpainted beyond it,
 * so paint at the frame's edge is closed along the edge. Empty where nothing is painted.
 */
export function traceContour(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: TraceOptions,
): string {
  const tracer = new Tracer(rgba, width, height, options);
  tracer.scan();
  return tracer.path();
}
