import { describe, expect, it } from 'vitest';

import { qwenImage21Manifest } from './fixtures/qwen-image-2-1.ts';
import { imageRefsOf, imagesInOrder, withImageRefs, ImageInputNameSchema } from './image-input.ts';
import { ManifestSchema } from './manifest.ts';
import { GenerationRequestSchema } from './request.ts';
import { validateRequest } from './request-check.ts';
import { jobImages, jobReads } from './resolved-job.ts';

import type { ResolvedImage } from './resolved-job.ts';

const fixture = qwenImage21Manifest as { modes: Record<string, unknown> };
const manifest = ManifestSchema.parse({
  ...fixture,
  modes: {
    ...fixture.modes,
    guided: { images: { control: { min: 1, max: 1 }, style: { min: 0, max: 2 } } },
  },
});

const BASE = {
  projectId: 'prj_0123456789',
  threadId: 'thr_abcdefghjk',
  model: manifest.id,
  mode: 'guided',
  prompt: 'a coin',
};

const codes = (change: Record<string, unknown>): string[] =>
  validateRequest(GenerationRequestSchema.parse({ ...BASE, ...change }), manifest).map(
    (i) => i.code,
  );

const image = (ref: ResolvedImage['ref'], digit: string): ResolvedImage => ({
  ref,
  sha256: digit.repeat(64),
  path: `E:\\in\\${digit}.png`,
  width: 64,
  height: 64,
});

describe('named image inputs in a request', () => {
  it('accepts the pictures a mode declares, within its counts', () => {
    expect(codes({ images: { control: ['frm_0000000001'] } })).toEqual([]);
    expect(
      codes({
        images: { control: ['frm_0000000001'], style: ['ast_0000000002', 'ast_0000000003'] },
      }),
    ).toEqual([]);
  });

  it('refuses a missing required input, too many pictures and a name the mode does not take', () => {
    expect(codes({})).toEqual(['image-count']);
    expect(codes({ images: { control: ['frm_0000000001', 'frm_0000000002'] } })).toEqual([
      'image-count',
    ]);
    expect(codes({ images: { control: ['frm_0000000001'], depth: ['frm_0000000002'] } })).toEqual([
      'image-not-taken',
    ]);
  });

  it('keeps refs, init and mask for their own fields', () => {
    expect(ImageInputNameSchema.safeParse('control').success).toBe(true);
    for (const name of ['refs', 'init', 'mask', 'Control', '1a']) {
      expect(ImageInputNameSchema.safeParse(name).success).toBe(false);
    }
  });
});

describe('every picture of a request, in one list', () => {
  const request = {
    refs: ['ast_0000000001', 'ast_0000000002'] as const,
    init: 'frm_0000000003' as const,
    images: { control: ['frm_0000000004' as const], style: ['frm_0000000005' as const] },
  };

  it('lists refs, init, then each name, and lays values back where they came from', () => {
    const placed = imageRefsOf(request);
    expect(placed.map((one) => one.ref)).toEqual([
      'ast_0000000001',
      'ast_0000000002',
      'frm_0000000003',
      'frm_0000000004',
      'frm_0000000005',
    ]);
    expect(imagesInOrder(request, ['a', 'b', 'c', 'd', 'e'])).toEqual({
      refs: ['a', 'b'],
      init: 'c',
      images: { control: ['d'], style: ['e'] },
    });
    expect(
      withImageRefs(
        request,
        placed.map(() => 'ast_0000000009' as const),
      ).images,
    ).toEqual({
      control: ['ast_0000000009'],
      style: ['ast_0000000009'],
    });
  });

  it('leaves a request with no named input without an images field', () => {
    expect(imagesInOrder({ refs: ['x'] as never }, ['a'])).toEqual({ refs: ['a'] });
  });
});

describe('a job that holds named pictures', () => {
  const job = {
    refs: [image('ast_0000000001', 'a')],
    images: { control: [image('frm_0000000002', 'b')] },
  };

  it('lists them, and reads them, so a frame in use as a named input refuses its delete', () => {
    expect(jobImages(job).map((one) => one.ref)).toEqual(['ast_0000000001', 'frm_0000000002']);
    expect(jobReads(job)).toContain('frm_0000000002');
  });
});
