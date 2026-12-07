import { describe, expect, it } from 'vitest';

import { frameKey } from '../../frames/index.ts';
import { makeFakeAdapter } from '../../testing/index.ts';
import { resolveRequest } from './resolve-request.ts';

import type { ResolveInput } from './resolve-request.ts';
import type { GenerationRequest, ResolvedImage } from '@onart/contracts';

const { manifest } = makeFakeAdapter();

const REQUEST: GenerationRequest = {
  projectId: 'prj_0000000001',
  threadId: 'thr_0000000001',
  model: 'fake-model',
  mode: 't2i',
  prompt: 'a yellow coin',
};

const image = (ref: ResolvedImage['ref'], width: number, height: number): ResolvedImage => ({
  ref,
  sha256: 'a'.repeat(64),
  path: 'E:\\refs\\one.png',
  width,
  height,
});

const resolve = (
  request: Partial<GenerationRequest> = {},
  images: Partial<ResolveInput['images']> = {},
) => {
  const resolution = resolveRequest({
    request: { ...REQUEST, ...request },
    manifest,
    adapterVersion: '2.0.0+lock.test',
    images: { refs: [], ...images },
    loras: [],
  });
  return { warnings: resolution.warnings, job: resolution.job(7, 'job_0000000001') };
};

describe('resolveRequest', () => {
  it('walks adapter defaults → profile: standard 512 square, defaults for the rest', () => {
    const { job, warnings } = resolve();

    expect(job).toEqual({
      jobId: 'job_0000000001',
      model: 'fake-model',
      adapterVersion: '2.0.0+lock.test',
      mode: 't2i',
      profile: 'standard',
      prompt: 'a yellow coin',
      promptResolved: 'a yellow coin',
      negative: '',
      seed: 7,
      width: 512,
      height: 512,
      steps: 10,
      cfg: 1,
      sampler: 'euler',
      scheduler: 'simple',
      transparent: false,
      refs: [],
      loras: [],
    });
    expect(warnings).toEqual([]);
  });

  it('takes any advanced cfg from 0 up to the engine bound, beyond the manifest slider range', () => {
    expect(resolve({ advanced: { cfg: 0 } }).job.cfg).toBe(0);
    expect(resolve({ advanced: { cfg: 50 } }).job.cfg).toBe(50);
  });

  it('carries `of` to the job and keeps it out of the frame key', () => {
    const repeated = resolve({ of: 'frm_0000000003' }).job;

    expect(repeated.of).toBe('frm_0000000003');
    expect(frameKey(repeated)).toBe(frameKey(resolve().job));
  });

  it('takes the profile steps, then lets advanced override them', () => {
    expect(resolve({ profile: 'sketch' }).job).toMatchObject({ width: 256, steps: 5 });
    expect(resolve({ profile: 'sketch', advanced: { steps: 12, cfg: 3 } }).job).toMatchObject({
      steps: 12,
      cfg: 3,
    });
  });

  it.each([
    ['4:5', 456, 570],
    ['16:9', 688, 387],
    ['9:16', 387, 688],
  ])('lays the aspect %s at the profile area, in whole pixels', (aspect, width, height) => {
    expect(resolve({ aspect }).job).toMatchObject({ width, height });
  });

  it('lays the ratio on the requested size instead of the profile area', () => {
    // 1024 at 16:9 is 1365 × 768, scaled into the model's 1024 limit as a whole
    expect(resolve({ aspect: '16:9', size: 1024 }).job).toMatchObject({ width: 1024, height: 576 });
    expect(resolve({ size: 256 }).job).toMatchObject({ width: 256, height: 256 });
  });

  it('keeps the init image aspect at the requested size when img2img names a size only', () => {
    const init = image('frm_0000000001', 1000, 500);
    const { job } = resolve(
      { mode: 'img2img', init: 'frm_0000000001', size: 256 },
      { refs: [], init },
    );

    expect(job).toMatchObject({ width: 362, height: 181 });
  });

  it('keeps the init image aspect when img2img names none', () => {
    const init = image('frm_0000000001', 1000, 500);
    const { job } = resolve({ mode: 'img2img', init: 'frm_0000000001' }, { refs: [], init });

    expect(job).toMatchObject({
      width: 724,
      height: 362,
      strength: 0.5,
      parentId: 'frm_0000000001',
    });
    expect(job.init).toEqual(init);
    expect(
      resolve({ mode: 'img2img', strength: 0.9, init: 'frm_0000000001' }, { init }).job.strength,
    ).toBe(0.9);
  });

  it('sizes an edit from the first ref at the profile area (the contracts function)', () => {
    const ref = image('ast_0000000002', 1000, 500);
    const { job, warnings } = resolve({ mode: 'edit', refs: ['ast_0000000002'] }, { refs: [ref] });

    expect(job).toMatchObject({ width: 736, height: 352 });
    expect(job.parentId).toBeUndefined();
    expect(warnings).toEqual([]);
  });

  it('gives an edit the shape it asks at the same area, and the first ref shape when it asks none', () => {
    const ref = image('ast_0000000002', 1000, 500);
    const own = resolve({ mode: 'edit', refs: ['ast_0000000002'] }, { refs: [ref] });
    const square = resolve(
      { mode: 'edit', refs: ['ast_0000000002'], aspect: '1:1' },
      { refs: [ref] },
    );
    const wide = resolve(
      { mode: 'edit', refs: ['ast_0000000002'], aspect: '16:9' },
      { refs: [ref] },
    );
    const ofT2i = resolve({ aspect: '16:9' });

    expect(own.job).toMatchObject({ width: 736, height: 352 });
    expect(square.job).toMatchObject({ width: 512, height: 512 });
    expect(wide.job).toMatchObject({ width: 688, height: 387 });
    expect(wide.job).toMatchObject({ width: ofT2i.job.width, height: ofT2i.job.height });
    expect(square.warnings).toEqual([]);
    expect(square.job.parentId).toBeUndefined();
  });

  it('keeps the proportion of the first ref in an edit and takes the area from size', () => {
    const ref = image('ast_0000000002', 1000, 500);
    const sized = resolve({ mode: 'edit', refs: ['ast_0000000002'], size: 704 }, { refs: [ref] });

    expect(sized.job).toMatchObject({ width: 992, height: 512, areaSide: 704 });
    expect(sized.warnings).toEqual([]);
    // the area is bounded by the model's largest profile (the fake's detail, 1024): 8192 cannot reach the encoder as a 67 MP render
    const huge = resolve({ mode: 'edit', refs: ['ast_0000000002'], size: 8192 }, { refs: [ref] });
    expect(huge.job).toMatchObject({ width: 1440, height: 736, areaSide: 1024 });
    expect(huge.warnings).toEqual([
      expect.stringContaining('capped to 1024'),
      expect.stringContaining('outside the model'),
    ]);
    // an explicit width × height is the frame's size in an edit, as outside one: no area is set
    const slid = resolve(
      { mode: 'edit', refs: ['ast_0000000002'], aspect: { width: 640, height: 640 } },
      { refs: [ref] },
    );
    expect(slid.job).toMatchObject({ width: 640, height: 640 });
    expect(slid.job).not.toHaveProperty('areaSide');
    expect(slid.warnings).toEqual([]);
  });

  it('lays the shape an edit asks on the area its size sets', () => {
    const ref = image('ast_0000000002', 1000, 500);
    const shaped = resolve(
      { mode: 'edit', refs: ['ast_0000000002'], aspect: '1:1', size: 704 },
      { refs: [ref] },
    );

    expect(shaped.job).toMatchObject({ width: 704, height: 704, areaSide: 704 });
    expect(shaped.warnings).toEqual([]);
    const off = resolve(
      { mode: 'edit', refs: ['ast_0000000002'], aspect: '1:1', size: 700 },
      { refs: [ref] },
    );
    expect(off.job).toMatchObject({ width: 704, height: 704, areaSide: 704 });
    expect(off.warnings).toEqual([expect.stringContaining('steps of 32')]);
  });

  it('gives an edit whose size equals a profile long side that profile frame, with no scale into the limits', () => {
    const ref = image('ast_0000000002', 1000, 500);
    const detail = resolve(
      { mode: 'edit', refs: ['ast_0000000002'], profile: 'detail' },
      { refs: [ref] },
    );
    const sized = resolve({ mode: 'edit', refs: ['ast_0000000002'], size: 1024 }, { refs: [ref] });

    expect(sized.job).toMatchObject({ width: detail.job.width, height: detail.job.height });
    expect(detail.job).not.toHaveProperty('areaSide');
    expect(sized.job).toMatchObject({ width: 1440, height: 736, areaSide: 1024 });
  });

  it('copies the model files into the job, and leaves them out when there are none', () => {
    const files = { diffusion: { variant: 'int8', sha256: 'c'.repeat(64) } };
    const resolution = resolveRequest({
      request: REQUEST,
      manifest,
      adapterVersion: '2.0.0+lock.test',
      images: { refs: [] },
      loras: [],
      files,
    });

    expect(resolution.job(7, 'job_0000000001').files).toEqual(files);
    expect(resolve().job).not.toHaveProperty('files');
  });

  it('has the first frame ref as the parent of an edit, and none for a reference', () => {
    const ref = image('frm_0000000009', 512, 512);
    expect(resolve({ mode: 'edit', refs: ['frm_0000000009'] }, { refs: [ref] }).job.parentId).toBe(
      'frm_0000000009',
    );
    const withRefMode = {
      ...manifest,
      modes: { ...manifest.modes, ref: { label: 'Reference', refs: { min: 1, max: 2 } } },
    };
    const referenced = resolveRequest({
      request: { ...REQUEST, mode: 'ref', refs: ['frm_0000000009'] },
      manifest: withRefMode,
      adapterVersion: '2.0.0+lock.test',
      images: { refs: [ref] },
      loras: [],
    });
    expect(referenced.job(7, 'job_0000000001').parentId).toBeUndefined();
  });

  describe('the negative prompt', () => {
    it('raises cfg to cfgWithNegative and warns', () => {
      const { job, warnings } = resolve({ negative: 'blurry' });

      expect(job).toMatchObject({ negative: 'blurry', cfg: 2 });
      expect(warnings).toEqual([expect.stringContaining('raised from 1 to 2')]);
    });

    it('leaves an explicit advanced cfg alone and warns that cfg 1 ignores the negative', () => {
      const { job, warnings } = resolve({ negative: 'blurry', advanced: { cfg: 1 } });

      expect(job.cfg).toBe(1);
      expect(warnings).toEqual([expect.stringContaining('no effect at cfg 1')]);
    });

    it('keeps a lead-set cfg below 1 with a negative and warns that the negative takes over there', () => {
      const { job, warnings } = resolve({ negative: 'blurry', advanced: { cfg: 0.5 } });

      expect(job.cfg).toBe(0.5);
      expect(warnings).toEqual([
        expect.stringContaining('Below cfg 1 the negative prompt takes over'),
      ]);
    });

    it('does nothing for a blank negative or a cfg already above 1', () => {
      expect(resolve({ negative: '   ' }).job).toMatchObject({ negative: '', cfg: 1 });
      const high = resolve({ negative: 'blurry', advanced: { cfg: 4 } });
      expect(high.job.cfg).toBe(4);
      expect(high.warnings).toEqual([]);
    });
  });

  describe('the style paragraph', () => {
    it('follows the prompt in promptResolved, trimmed, and leaves prompt as the subject', () => {
      const { job } = resolve({ style: '  watercolor, soft light \n' });

      expect(job).toMatchObject({
        prompt: 'a yellow coin',
        style: 'watercolor, soft light',
        promptResolved: 'a yellow coin\n\nwatercolor, soft light',
      });
    });

    it('is no style when blank or absent', () => {
      const { job } = resolve({ style: '   ' });

      expect(job.promptResolved).toBe('a yellow coin');
      expect(job).not.toHaveProperty('style');
    });

    it('sits inside the transparency dialect', () => {
      const { job } = resolve({ style: 'ink', transparent: true });

      expect(job.promptResolved).toBe('[rgba] a yellow coin\n\nink [/rgba]');
    });

    it('makes two styles two frame keys, and the same text a twin', () => {
      const key = (style?: string) => frameKey(resolve(style === undefined ? {} : { style }).job);

      expect(key('ink')).not.toBe(key('watercolor'));
      expect(key('ink')).not.toBe(key());
      expect(key('ink')).toBe(key(' ink '));
    });
  });

  describe('transparency', () => {
    it('wraps the prompt in the dialect and keeps the prompt as typed', () => {
      const { job } = resolve({ transparent: true });

      expect(job).toMatchObject({
        transparent: true,
        prompt: 'a yellow coin',
        promptResolved: '[rgba] a yellow coin [/rgba]',
      });
    });

    it('ignores transparency on a model that cannot do it, with a warning', () => {
      const withoutRgba = {
        ...manifest,
        features: { ...manifest.features, transparent: false as const },
      };
      const resolution = resolveRequest({
        request: { ...REQUEST, transparent: true },
        manifest: withoutRgba,
        adapterVersion: 'x',
        images: { refs: [] },
        loras: [],
      });

      expect(resolution.job(1, 'job_0000000001')).toMatchObject({
        transparent: false,
        promptResolved: 'a yellow coin',
      });
      expect(resolution.warnings).toEqual([expect.stringContaining('cannot make transparent')]);
    });
  });

  it('drops the negative of a model that has none, warning only when one was asked for', () => {
    const plain = { ...manifest, features: { ...manifest.features, negative: false as const } };
    const run = (negative?: string) =>
      resolveRequest({
        request: { ...REQUEST, ...(negative === undefined ? {} : { negative }) },
        manifest: plain,
        adapterVersion: 'x',
        images: { refs: [] },
        loras: [],
      });

    expect(run('blurry').job(1, 'job_0000000001').negative).toBe('');
    expect(run('blurry').warnings).toEqual([expect.stringContaining('no negative prompt')]);
    expect(run().warnings).toEqual([]);
  });

  describe('the adapter default negative', () => {
    const withDefault = {
      ...manifest,
      defaults: { ...manifest.defaults, negative: 'blurry, low quality' },
    };
    const jobOf = (request: GenerationRequest) =>
      resolveRequest({
        request,
        manifest: withDefault,
        adapterVersion: 'x',
        images: { refs: [] },
        loras: [],
      }).job(1, 'job_0000000001');

    it('is used when the request has none', () => {
      expect(jobOf(REQUEST)).toMatchObject({ negative: 'blurry, low quality', cfg: 2 });
    });

    it('stays out when the request asks for an empty negative', () => {
      expect(jobOf({ ...REQUEST, negative: '' }).negative).toBe('');
      expect(jobOf({ ...REQUEST, negative: '  ' }).negative).toBe('');
    });
  });

  describe('an inpaint, sized by its base', () => {
    const base = image('frm_0000000005', 1000, 750);
    const mask = image('ast_0000000006', 1000, 750);

    it('has the base own width and height, whatever profile is asked, the base as parent and the mask in the job', () => {
      const small = resolve({ mode: 'inpaint', profile: 'sketch' }, { init: base, mask });
      const big = resolve({ mode: 'inpaint', profile: 'detail' }, { init: base, mask });

      expect(small.job).toMatchObject({
        width: 1000,
        height: 750,
        parentId: 'frm_0000000005',
        mask,
      });
      expect(big.job).toMatchObject({ width: 1000, height: 750 });
      expect(small.warnings).toEqual([]);
    });

    it('ignores an aspect and a size in the request, with a warning for each', () => {
      const { job, warnings } = resolve(
        { mode: 'inpaint', aspect: '16:9', size: 2048 },
        { init: base, mask },
      );

      expect(job).toMatchObject({ width: 1000, height: 750 });
      expect(job.areaSide).toBeUndefined();
      expect(warnings).toHaveLength(2);
      expect(warnings.join(' ')).toMatch(/aspect 16:9 was ignored.*1000×750/);
      expect(warnings.join(' ')).toMatch(/size 2048 was ignored/);
    });

    it('draws a base off the grid in the box that covers it, and a base past the limits scaled into one', () => {
      const off = resolve({ mode: 'inpaint' }, { init: base, mask });
      expect(off.job).toMatchObject({ draw: { width: 1000, height: 752, left: 0, top: 1 } });
      expect(off.job.draw).not.toHaveProperty('scaled');

      const big = image('frm_0000000008', 1500, 1000);
      const past = resolve(
        { mode: 'inpaint' },
        { init: big, mask: image('ast_0000000009', 1500, 1000) },
      );
      expect(past.job).toMatchObject({
        width: 1500,
        height: 1000,
        draw: { width: 1024, height: 688, left: 0, top: 0, scaled: true },
      });

      const even = resolve(
        { mode: 'inpaint' },
        { init: image('frm_0000000010', 512, 512), mask: image('ast_0000000011', 512, 512) },
      );
      expect(even.job).not.toHaveProperty('draw');
    });

    it('refuses a mask of another size than its base, never scaling it', () => {
      const wrong = image('ast_0000000007', 500, 375);

      expect(() => resolve({ mode: 'inpaint' }, { init: base, mask: wrong })).toThrow(
        expect.objectContaining({
          code: 'INVALID_INPUT',
          details: expect.objectContaining({ reason: 'mask-size' }) as unknown,
        }),
      );
    });
  });

  it('throws INVALID_INPUT for a profile or mode the manifest lacks', () => {
    expect(() => resolve({ profile: 'huge' })).toThrow('no profile huge');
    expect(() => resolve({ mode: 'warp' })).toThrow('no mode warp');
  });
});
