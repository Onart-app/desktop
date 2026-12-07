import { describe, expect, it } from 'vitest';

import { dragCrop, gripAt, isWholePicture, wholePicture } from './crop-rect.ts';
import {
  cropAsk,
  dragFrame,
  marginsOf,
  movePicture,
  scalePicture,
  startCrop,
  typeSize,
} from './crop-state.ts';

const SIZE = { width: 1000, height: 600 };
const INSIDE = { left: 100, top: 100, width: 400, height: 200 };

describe('the crop rectangle', () => {
  it('starts as the whole picture, and any smaller rectangle, one pixel included, is a crop', () => {
    expect(isWholePicture(wholePicture(SIZE), SIZE)).toBe(true);
    expect(isWholePicture({ left: 0, top: 0, width: 1000, height: 599 }, SIZE)).toBe(false);
    expect(isWholePicture({ left: 5, top: 5, width: 1, height: 1 }, SIZE)).toBe(false);
  });

  it('a handle moves its edges and stops at the picture and at one pixel, with no other minimum', () => {
    expect(dragCrop(INSIDE, 'se', { dx: -9000, dy: -9000 }, SIZE)).toEqual({
      left: 100,
      top: 100,
      width: 1,
      height: 1,
    });
    expect(dragCrop(INSIDE, 'nw', { dx: -9000, dy: -9000 }, SIZE)).toEqual({
      left: 0,
      top: 0,
      width: 500,
      height: 300,
    });
    expect(dragCrop(INSIDE, 'e', { dx: 9000, dy: 0 }, SIZE)).toEqual({
      left: 100,
      top: 100,
      width: 900,
      height: 200,
    });
    expect(dragCrop(INSIDE, 'n', { dx: 0, dy: 40.4 }, SIZE)).toEqual({
      left: 100,
      top: 140,
      width: 400,
      height: 160,
    });
  });

  it('moving keeps the size and stops at the edge', () => {
    expect(dragCrop(INSIDE, 'move', { dx: 9000, dy: 9000 }, SIZE)).toEqual({
      left: 600,
      top: 400,
      width: 400,
      height: 200,
    });
    expect(dragCrop(INSIDE, 'move', { dx: -9000, dy: -9000 }, SIZE)).toEqual({
      left: 0,
      top: 0,
      width: 400,
      height: 200,
    });
  });

  it('Shift keeps the shape the rectangle had when the press began', () => {
    const corner = dragCrop(INSIDE, 'se', { dx: 100, dy: 10, keepRatio: true }, SIZE);
    expect(corner.width / corner.height).toBeCloseTo(2, 1);
    expect(corner).toMatchObject({ left: 100, top: 100, width: 500 });
    // as far as the picture allows: the right edge stops it first
    const far = dragCrop(INSIDE, 'se', { dx: 9000, dy: 9000, keepRatio: true }, SIZE);
    expect(far).toEqual({ left: 100, top: 100, width: 900, height: 450 });
    const side = dragCrop(INSIDE, 'e', { dx: 100, dy: 0, keepRatio: true }, SIZE);
    expect(side.width / side.height).toBeCloseTo(2, 1);
    expect(side.left).toBe(100);
    expect(side.top + side.height).toBeLessThanOrEqual(SIZE.height);
  });

  it('typed sizes move the frame by the anchor: 900 × 1100 centred on 768 × 1024 is left −66, top −38', () => {
    const picture = { width: 768, height: 1024 };
    const draws = { size: picture, grow: true };
    const typed = typeSize(startCrop(picture), draws, { width: 900, height: 1100 }, 'c');
    expect(cropAsk(typed).rect).toEqual({ left: -66, top: -38, width: 900, height: 1100 });
    expect(marginsOf(typed, picture)).toEqual({ left: 66, top: 38, right: 66, bottom: 38 });
    // the top left cell keeps the old picture there: the canvas grows right and down
    const corner = typeSize(startCrop(picture), draws, { width: 900, height: 1100 }, 'nw');
    expect(cropAsk(corner).rect).toMatchObject({ left: 0, top: 0 });
    // no model draws the margin: the frame stays inside the picture
    const cover = { size: picture, grow: false };
    const cut = typeSize(startCrop(picture), cover, { width: 900, height: 500 }, 'c');
    expect(cut.frame).toEqual({ left: 0, top: 262, width: 768, height: 500 });
  });

  it('an edge passes the picture only where a model draws the margin', () => {
    const picture = { width: 1000, height: 600 };
    const start = startCrop(picture);
    const out = { dx: 80, dy: 0 };
    expect(dragFrame(start, 'e', out, { size: picture, grow: false }).frame.width).toBe(1000);
    expect(dragFrame(start, 'e', out, { size: picture, grow: true }).frame.width).toBe(1080);
  });

  it('the picture moves under a frame that stays, and covers it where no margin is drawn', () => {
    const picture = { width: 1000, height: 600 };
    const cover = { size: picture, grow: false };
    const draws = { size: picture, grow: true };
    const inside = dragFrame(startCrop(picture), 'se', { dx: -400, dy: -200 }, cover);
    expect(movePicture(inside, cover, { dx: -9000, dy: 0 }).place.left).toBe(-400);
    const moved = movePicture(inside, draws, { dx: 90, dy: 0 });
    expect(moved.frame).toEqual(inside.frame);
    expect(moved.place.left).toBe(90);
    // the scale never leaves the frame uncovered without a margin, and never passes the studio's range
    expect(scalePicture(inside, cover, 0.01).place.scale).toBeCloseTo(2 / 3, 5);
    expect(scalePicture(inside, draws, 100).place.scale).toBe(8);
  });

  it('a press grabs the nearest handle, then a side line, then the inside', () => {
    expect(gripAt(INSIDE, { x: 102, y: 98 }, 12)).toBe('nw');
    expect(gripAt(INSIDE, { x: 300, y: 103 }, 12)).toBe('n');
    expect(gripAt(INSIDE, { x: 200, y: 100 }, 12)).toBe('n');
    expect(gripAt(INSIDE, { x: 250, y: 200 }, 12)).toBe('move');
    expect(gripAt(INSIDE, { x: 900, y: 500 }, 12)).toBeUndefined();
  });
});
