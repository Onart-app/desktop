import { describe, expect, it } from 'vitest';

import { traceContour } from './mask-trace.ts';

/** RGBA pixels of a `width` × `height` box with full alpha where `painted(x, y)`. */
function box(width: number, height: number, painted: (x: number, y: number) => boolean) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      rgba[(y * width + x) * 4 + 3] = painted(x, y) ? 255 : 0;
    }
  }
  return rgba;
}

/** The loops of a path: each subpath's points. */
function loops(path: string): { x: number; y: number }[][] {
  return path
    .split('Z')
    .filter((one) => one !== '')
    .map((one) =>
      one
        .slice(1)
        .split('L')
        .map((point) => {
          const [x = 0, y = 0] = point.split(' ').map(Number);
          return { x, y };
        }),
    );
}

const WHOLE = { x: 0, y: 0, step: 1 };

describe('traceContour', () => {
  it('draws nothing where nothing is painted', () => {
    expect(
      traceContour(
        box(8, 8, () => false),
        8,
        8,
        WHOLE,
      ),
    ).toBe('');
  });

  it('runs one closed loop round a square, half a pixel out from its edge pixels', () => {
    const [loop, ...rest] = loops(
      traceContour(
        box(10, 10, (x, y) => x >= 3 && x < 7 && y >= 2 && y < 8),
        10,
        10,
        WHOLE,
      ),
    );
    expect(rest).toEqual([]);
    const xs = (loop ?? []).map((at) => at.x);
    const ys = (loop ?? []).map((at) => at.y);
    // the line crosses halfway between a painted pixel's centre and an empty one's
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([3, 7]);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([2, 8]);
  });

  it('runs a second loop round a hole', () => {
    const path = traceContour(
      box(
        12,
        12,
        (x, y) => x > 0 && x < 11 && y > 0 && y < 11 && !(x > 4 && x < 8 && y > 4 && y < 8),
      ),
      12,
      12,
      WHOLE,
    );
    expect(loops(path)).toHaveLength(2);
  });

  it('runs one loop per blob', () => {
    const path = traceContour(
      box(20, 8, (x, y) => y > 1 && y < 6 && ((x > 1 && x < 6) || (x > 11 && x < 17))),
      20,
      8,
      WHOLE,
    );
    expect(loops(path)).toHaveLength(2);
  });

  it('closes paint at the frame edge along the edge', () => {
    const [loop] = loops(
      traceContour(
        box(6, 6, (x) => x < 3),
        6,
        6,
        WHOLE,
      ),
    );
    const xs = (loop ?? []).map((at) => at.x);
    expect(Math.min(...xs)).toBe(0);
    expect((loop ?? []).some((at) => at.y === 0)).toBe(true);
    expect((loop ?? []).some((at) => at.y === 6)).toBe(true);
  });

  it('places the line from the box origin and puts the crossing where the coverage is half', () => {
    const rgba = box(4, 1, (x) => x < 2);
    // the third pixel is a quarter covered, the second three quarters
    rgba[3] = 255;
    rgba[7] = 192;
    rgba[11] = 64;
    rgba[15] = 0;
    const xs =
      loops(traceContour(rgba, 4, 1, { x: 100, y: 50, step: 1 }))[0]?.map((at) => at.x) ?? [];
    expect(Math.max(...xs)).toBeCloseTo(100 + 1.5 + 0.5 + (128 - 192) / (64 - 192) - 0.5, 0);
    expect(Math.min(...xs)).toBeCloseTo(100, 0);
  });

  it('samples every other pixel at step 2 and keeps the outline within a pixel or two', () => {
    const painted = (x: number, y: number): boolean => x >= 8 && x < 24 && y >= 8 && y < 24;
    const fine = loops(traceContour(box(32, 32, painted), 32, 32, WHOLE))[0] ?? [];
    const coarse =
      loops(traceContour(box(32, 32, painted), 32, 32, { x: 0, y: 0, step: 2 }))[0] ?? [];
    expect(coarse.length).toBeLessThanOrEqual(fine.length);
    const span = (points: { x: number }[]): number[] => [
      Math.min(...points.map((at) => at.x)),
      Math.max(...points.map((at) => at.x)),
    ];
    span(coarse).forEach((edge, index) => {
      expect(Math.abs(edge - (span(fine)[index] ?? 0))).toBeLessThanOrEqual(2);
    });
  });
});
