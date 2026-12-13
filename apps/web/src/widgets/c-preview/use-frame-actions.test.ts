import { GenerationRequestSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { frameFixture } from '../../testing/fixtures.ts';
import { frameAspect, refineRequestOf } from '../../entities/frame/index.ts';

import type { GeneratedFrame } from '@onart/contracts';

/** The refine request of `frame` in `mode`, a plan that carries no pictures. */
const refineRequest = (frame: GeneratedFrame, mode: string) =>
  refineRequestOf(frame, { mode, carried: { left: 0 } });

describe('refineRequestOf', () => {
  it("is img2img from the frame at the detail profile, in the frame's own project and thread", () => {
    const frame = frameFixture('frm_000000000a');
    expect(refineRequest(frame, 'img2img')).toEqual({
      projectId: 'prj_0000000001',
      threadId: 'thr_0000000001',
      model: 'qwen-image-2.1',
      mode: 'img2img',
      prompt: 'a fox in snow',
      negative: 'blurry',
      profile: 'detail',
      init: 'frm_000000000a',
      asVersion: true,
      aspect: '2:3',
      seeds: [4242],
    });
  });

  it('carries transparency and LoRAs, and leaves an empty negative out', () => {
    const frame = frameFixture('frm_000000000a', {
      negative: '',
      transparent: true,
      loras: [{ name: 'styles/ink.safetensors', sha256: 'c'.repeat(64), strength: 0.8 }],
    });
    const request = refineRequest(frame, 'tint');
    expect(request).toMatchObject({
      mode: 'tint',
      transparent: true,
      loras: [{ name: 'styles/ink.safetensors', strength: 0.8 }],
    });
    expect(request).not.toHaveProperty('negative');
  });

  it("names the frame's own aspect, so the waiting tile has its shape", () => {
    const frame = frameFixture('frm_000000000a', { width: 1536, height: 1024 });
    expect(refineRequest(frame, 'img2img').aspect).toBe('3:2');
  });

  it('is a request the contract accepts', () => {
    const request = refineRequest(frameFixture('frm_000000000a'), 'img2img');
    expect(GenerationRequestSchema.safeParse(request).success).toBe(true);
  });
});

describe('frameAspect', () => {
  it.each([
    [1024, 1536, '2:3'],
    [1920, 1080, '16:9'],
    [768, 768, '1:1'],
    [832, 1216, '13:19'],
  ])('reduces %i×%i to %s', (width, height, expected) => {
    expect(frameAspect({ width, height })).toBe(expected);
  });

  it('keeps each part to three digits for a size that does not reduce', () => {
    const aspect = frameAspect({ width: 2047, height: 1031 });
    const [w, h] = aspect.split(':').map(Number);
    expect(aspect).toMatch(/^[1-9]\d{0,2}:[1-9]\d{0,2}$/);
    expect((w ?? 0) / (h ?? 1)).toBeCloseTo(2047 / 1031, 2);
  });
});
