import { AREA_MIN } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { frameKey } from '../../frames/index.ts';
import { makeFakeAdapter } from '../../testing/index.ts';
import { detailBoxes } from './detail-boxes.ts';
import { resolveRequest } from './resolve-request.ts';

import type { ChannelPixels } from './detail-boxes.ts';
import type { DetailBox, GenerationRequest, ResolvedImage } from '@onart/contracts';

/** A channel of a frame with painted rectangles (`left`, `top`, `right`, `bottom`, inclusive). */
const painted = (
  width: number,
  height: number,
  ...areas: readonly [number, number, number, number][]
): ChannelPixels => {
  const values = new Uint8Array(width * height);
  for (const [left, top, right, bottom] of areas) {
    for (let y = top; y <= bottom; y += 1) {
      values.fill(AREA_MIN, y * width + left, y * width + right + 1);
    }
  }
  return { width, height, values };
};

describe('detailBoxes', () => {
  it('gives one box a connected area, grown by half its long side on every side and clamped to the frame', () => {
    const channel = painted(400, 300, [100, 100, 139, 119], [380, 280, 399, 299]);

    expect(detailBoxes(channel)).toEqual([
      // 40 × 20: the margin is half the long side, 20, on every side
      { x: 80, y: 80, width: 80, height: 60, bounds: { x: 100, y: 100, width: 40, height: 20 } },
      // 20 × 20 at the frame's corner: the margin floor of 16, clamped to the frame
      { x: 364, y: 264, width: 36, height: 36, bounds: { x: 380, y: 280, width: 20, height: 20 } },
    ]);
  });

  it('boxes a 30 px face at about twice its size: half its side is under the margin floor of 16', () => {
    const [face] = detailBoxes(painted(1000, 1000, [100, 100, 129, 129]));

    expect([face?.width, face?.height]).toEqual([62, 62]);
  });

  it('grows a big area by half its long side, and keeps an unpainted channel to no box', () => {
    expect(detailBoxes(painted(1000, 1000, [400, 400, 599, 499]))).toEqual([
      {
        x: 300,
        y: 300,
        width: 400,
        height: 300,
        bounds: { x: 400, y: 400, width: 200, height: 100 },
      },
    ]);
    expect(detailBoxes(painted(64, 64))).toEqual([]);
  });
});

describe('a request with detail areas', () => {
  const { manifest } = makeFakeAdapter();
  const base = (width: number, height: number): ResolvedImage => ({
    ref: 'frm_0000000001',
    sha256: 'a'.repeat(64),
    path: 'E:\\refs\\base.png',
    width,
    height,
  });
  const mask: ResolvedImage = { ...base(1003, 777), ref: 'ast_0000000002', sha256: 'b'.repeat(64) };
  const request: GenerationRequest = {
    projectId: 'prj_0000000001',
    threadId: 'thr_0000000001',
    model: 'fake-model',
    mode: 'img2img',
    prompt: 'a face',
    init: 'frm_0000000001',
    mask: 'ast_0000000002',
    detail: {},
  };
  const box = { x: 10, y: 20, width: 100, height: 120 };
  const resolve = (detail: boolean, boxes: readonly DetailBox[] = [box]) =>
    resolveRequest({
      request: detail ? request : { ...request, detail: undefined },
      manifest,
      adapterVersion: '2.0.0+lock.test',
      images: { refs: [], init: base(1003, 777), mask },
      loras: [],
      detail: detail ? { strength: 0.4, boxes: [...boxes] } : undefined,
    }).job(3, 'job_0000000001');

  it('keeps the base’s own size with no drawn box, and its key differs from the plain request’s', () => {
    const detailed = resolve(true);

    expect(detailed).toMatchObject({ width: 1003, height: 777, parentId: 'frm_0000000001' });
    expect(detailed.draw).toBeUndefined();
    expect(detailed.detail?.boxes).toHaveLength(1);
    expect(frameKey(detailed)).not.toBe(frameKey(resolve(false)));
  });

  it('carries no whole-frame strength when its only passes are detail areas, alone in a mask mode or in a start-image mode', () => {
    // a mask mode that takes a strength, as an edit model's may
    const withStrength = {
      ...manifest,
      modes: { ...manifest.modes, inpaint: { ...manifest.modes.inpaint, strength: 0.5 } },
    } as typeof manifest;
    const alone = (mode: string, over: object) =>
      resolveRequest({
        request: { ...request, mode },
        manifest: withStrength,
        adapterVersion: '2.0.0+lock.test',
        images: { refs: [], init: base(1003, 777), mask },
        loras: [],
        detail: { strength: 0.4, boxes: [box], ...over },
      }).job(3, 'job_0000000001');

    expect(resolve(false).strength).toBeTypeOf('number');
    expect(resolve(true)).not.toHaveProperty('strength');
    expect(alone('inpaint', { alone: true })).not.toHaveProperty('strength');
    expect(alone('inpaint', {})).toHaveProperty('strength');
  });

  it('keys the area’s own bounds, so no frame of the pass before them answers the request', () => {
    const bounds = { x: 40, y: 50, width: 30, height: 20 };

    expect(frameKey(resolve(true, [{ ...box, bounds }]))).not.toBe(frameKey(resolve(true)));
  });
});
