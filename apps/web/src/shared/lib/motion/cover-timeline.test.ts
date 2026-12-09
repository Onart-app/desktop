import { describe, expect, it } from 'vitest';

import { coverFloor, coverPlace } from './cover-place.ts';
import {
  COVER_FADE,
  COVER_FLOAT,
  COVER_HOLD,
  COVER_STEP,
  COVER_STILL,
  coverFrame,
} from './cover-timeline.ts';

const COUNT = 5;
const PAGE = { width: 432, height: 604 };

/** The place covers the page when each of the page's corners, carried back into the picture's own frame, lies inside the picture. */
function covers(place: ReturnType<typeof coverPlace>, box: typeof PAGE): boolean {
  const angle = (place.turn * Math.PI) / 180;
  return [-1, 1].every((sx) =>
    [-1, 1].every((sy) => {
      const px = (sx * box.width) / 2 - place.x;
      const py = (sy * box.height) / 2 - place.y;
      const x = (px * Math.cos(angle) + py * Math.sin(angle)) / place.scale;
      const y = (-px * Math.sin(angle) + py * Math.cos(angle)) / place.scale;
      return Math.abs(x) <= box.width / 2 && Math.abs(y) <= box.height / 2;
    }),
  );
}

describe('coverFrame', () => {
  it('floats the first picture in from the middle, then holds it drifting', () => {
    const start = coverFrame(0, COUNT).layers;
    expect(start).toHaveLength(1);
    expect(start[0]).toMatchObject({ index: 0, opacity: 1, zoom: 0, x: 0, y: 0, turn: 0 });
    const floated = coverFrame(COVER_FLOAT, COUNT).layers[0];
    expect(floated?.zoom).toBeGreaterThan(0.5);
    const held = coverFrame(COVER_HOLD - 1, COUNT).layers[0];
    expect(held?.zoom).toBeGreaterThan(floated?.zoom ?? 1);
    expect(held?.zoom).toBeLessThanOrEqual(1);
    expect(coverFrame(COVER_HOLD - 1, COUNT).layers).toHaveLength(1);
    // it keeps moving while it holds
    expect(coverFrame(3000, COUNT).layers[0]?.x).not.toBe(coverFrame(4000, COUNT).layers[0]?.x);
  });

  it('cross-fades into the next picture, which scales up as it comes, and never dips below the one that stands', () => {
    const mid = coverFrame(COVER_HOLD + COVER_FADE / 2, COUNT).layers;
    expect(mid.map((layer) => layer.index)).toEqual([0, 1]);
    expect(mid[0]?.opacity).toBe(1);
    expect(mid[1]?.opacity).toBeGreaterThan(0);
    expect(mid[1]?.opacity).toBeLessThan(1);
    expect(mid[1]?.zoom).toBeGreaterThan(0);
    const begun = coverFrame(COVER_HOLD, COUNT).layers;
    expect(begun[1]?.opacity).toBe(0);
    const done = coverFrame(COVER_STEP, COUNT).layers;
    expect(done).toHaveLength(1);
    expect(done[0]?.index).toBe(1);
    expect(done[0]?.opacity).toBe(1);
  });

  it('turns through any count of pictures with no end, and the same moment draws the same frame', () => {
    expect(coverFrame(12_345.5, COUNT)).toEqual(coverFrame(12_345.5, COUNT));
    const last = coverFrame(COVER_STEP * COUNT + COVER_HOLD + 1, COUNT).layers;
    expect(last.map((layer) => layer.index)).toEqual([0, 1]);
    const turn = coverFrame(COVER_STEP * (COUNT - 1) + COVER_HOLD + 1, COUNT).layers;
    expect(turn.map((layer) => layer.index)).toEqual([COUNT - 1, 0]);
    expect(coverFrame(COVER_STEP * 3, 1).layers).toHaveLength(1);
  });

  it('shows the first picture still when reduced motion is asked, and nothing for no pictures', () => {
    const still = coverFrame(12_345, COUNT, true);
    expect(still).toEqual(coverFrame(0, COUNT, true));
    expect(still.layers).toEqual([COVER_STILL]);
    expect(coverFrame(12_345, 0).layers).toEqual([]);
  });
});

describe('the cover rule', () => {
  it('covers the page at every sampled moment, in every layer, over the whole loop of a few pictures', () => {
    for (let t = 0; t <= COVER_STEP * 6; t += 97) {
      for (const layer of coverFrame(t, COUNT).layers) {
        expect(covers(coverPlace(layer, PAGE), PAGE)).toBe(true);
        expect(coverPlace(layer, PAGE).scale).toBeGreaterThanOrEqual(coverFloor(PAGE));
      }
    }
  });

  it('covers the page at the largest turn and move in every corner of the range, on a wide page and a tall one', () => {
    for (const box of [PAGE, { width: 800, height: 300 }, { width: 164, height: 314 }]) {
      for (const turn of [-1, -0.5, 0, 0.5, 1]) {
        for (const x of [-1, 1]) {
          for (const y of [-1, 1]) {
            const place = coverPlace({ ...COVER_STILL, x, y, turn }, box);
            expect(covers(place, box)).toBe(true);
          }
        }
      }
    }
  });
});
