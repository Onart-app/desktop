import { describe, expect, it } from 'vitest';

import { POSTCARD_HOLD, POSTCARD_MOVE, postcardFrame } from '../../../../shared/lib/index.ts';
import { wallView } from './wall-view.ts';

const BOX = { width: 432, height: 604, mark: 288 };
const MIDDLE = { x: 0, y: 0 };
const COUNT = 5;

describe('wallView', () => {
  it('stands one wallpaper whole while it stays, and grows the next from the O outward during the move', () => {
    const standing = wallView(postcardFrame(1000, COUNT), BOX, MIDDLE);
    expect(standing.layers).toHaveLength(1);
    expect(standing.layers[0]?.pageClip).toBeNull();
    expect(standing.layers[0]?.lensClip).toBeNull();

    const moving = wallView(postcardFrame(POSTCARD_HOLD + POSTCARD_MOVE / 2, COUNT), BOX, MIDDLE);
    expect(moving.layers.map((layer) => layer.index)).toEqual([0, 1]);
    expect(moving.layers[0]?.pageClip).toBeNull();
    expect(moving.layers[1]?.pageClip).not.toBeNull();
    expect(moving.layers[1]?.lensClip).not.toBeNull();
  });

  it('moves the picture in the O against the page when the sway leans', () => {
    const frame = postcardFrame(1000, COUNT);
    const still = wallView(frame, BOX, MIDDLE).layers[0];
    const leaning = wallView(frame, BOX, { x: 1, y: 0 }).layers[0];
    expect(leaning?.lens).not.toBe(still?.lens);
    expect(leaning?.page).not.toBe(still?.page);
    expect(leaning?.lens.startsWith('translate(14 0)')).toBe(true);
    expect(leaning?.page.startsWith('translate(-8 0)')).toBe(true);
  });
});
