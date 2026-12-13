import { describe, expect, it } from 'vitest';

import {
  carriedBy,
  detailAreasModeOf,
  detailAreasRequest,
  framePictures,
  leaveGone,
  NO_PICTURES,
  refineModeOf,
  refinePlanOf,
  refineRequest,
  refineRequestOf,
} from './refine.ts';

import type { GeneratedFrame } from './frame.ts';
import type { ModelInfo, ModelModeInfo } from './model-info.ts';
import type { FramePictures } from './refine.ts';

const PLAIN: ModelModeInfo = {
  name: 'img2img',
  label: 'Image to image',
  inputs: { refs: null, init: true, mask: false },
};
const WITH_REFS: ModelModeInfo = {
  name: 'img2img-refs',
  label: 'Image to image with references',
  inputs: { refs: { min: 0, max: 2 }, init: true, mask: false },
};
const EDIT: ModelModeInfo = {
  name: 'edit',
  label: 'Edit',
  inputs: { refs: { min: 1, max: 3 }, init: false, mask: false, size: 'firstRef', grid: 16 },
};
const MASKED: ModelModeInfo = {
  name: 'inpaint',
  label: 'Inpaint',
  inputs: { refs: { min: 0, max: 2 }, init: true, mask: true, size: 'init' },
};
const CONTROLLED: ModelModeInfo = {
  name: 'control',
  label: 'Control',
  inputs: {
    refs: null,
    init: true,
    mask: false,
    images: [{ name: 'control', min: 1, max: 1 }],
  },
};

const model = (modes: ModelModeInfo[]): ModelInfo => ({
  id: 'm',
  name: 'M',
  engine: 'comfy',
  modes,
  profiles: [
    { name: 'detail', label: 'Detail', longSide: 2048, steps: 30, cfg: 1, cfgWithNegative: 2 },
  ],
  aspects: ['1:1'],
  steps: { min: 1, max: 60 },
  cfg: { min: 1, max: 6, step: 0.5 },
  samplers: [],
  schedulers: [],
  supports: { loras: true, negative: true, transparent: true },
});

const FRAME = {
  id: 'frm_0000000001',
  projectId: 'prj_0000000001',
  threadId: 'thr_0000000001',
  width: 1024,
  height: 1024,
  model: 'm',
  prompt: 'a face',
  negative: '',
  seed: 5,
  transparent: false,
  loras: [],
  refs: ['a'.repeat(64), 'b'.repeat(64)],
} as unknown as GeneratedFrame;

const TWO: FramePictures = { refs: ['frm_0000000002', 'ast_0000000003'], images: {} };

describe('framePictures', () => {
  it('takes the stored references up to the count the frame used and the named ones it used', () => {
    const used = framePictures(
      { refs: ['a'.repeat(64)], images: { control: ['c'.repeat(64)] } },
      {
        refs: ['frm_0000000002', 'frm_0000000004'],
        images: { control: ['frm_0000000005'], style: ['frm_0000000006'] },
      },
    );
    expect(used).toEqual({
      refs: ['frm_0000000002'],
      images: { control: ['frm_0000000005'] },
    });
  });

  it('has none when the request is gone', () => {
    expect(framePictures(FRAME, undefined)).toEqual({ refs: [], images: {} });
  });
});

describe('leaveGone', () => {
  it('drops the pictures named gone and counts them', () => {
    const left = leaveGone(
      { refs: ['frm_0000000002', 'ast_0000000003'], images: { control: ['frm_0000000005'] } },
      new Set(['frm_0000000002', 'frm_0000000005']),
    );
    expect(left).toEqual({ pictures: { refs: ['ast_0000000003'], images: {} }, gone: 2 });
  });
});

describe('the mode of a pass that carries pictures', () => {
  it('is the first start-image mode that takes them, ahead of one that takes none', () => {
    const info = model([PLAIN, WITH_REFS]);
    expect(refineModeOf(info)).toBe('img2img');
    expect(refineModeOf(info, TWO)).toBe('img2img-refs');
  });

  it('is never a mode that edits from a base, and keeps today’s mode when none takes them', () => {
    expect(refineModeOf(model([EDIT, PLAIN]), TWO)).toBe('img2img');
  });

  it('skips a mode that needs a named picture the frame has none of', () => {
    const needs: ModelModeInfo = {
      ...CONTROLLED,
      name: 'needs-control',
      inputs: { ...CONTROLLED.inputs, refs: { min: 0, max: 2 } },
    };
    const info = model([needs, WITH_REFS]);
    expect(refineModeOf(info, TWO)).toBe('img2img-refs');
    expect(refineModeOf(info, { ...TWO, images: { control: ['frm_0000000005'] } })).toBe(
      'needs-control',
    );
  });

  it('for areas is a mask mode when the plain start-image mode takes none', () => {
    const info = model([PLAIN, MASKED]);
    expect(detailAreasModeOf(info, false)).toBe('img2img');
    expect(detailAreasModeOf(info, false, TWO)).toBe('inpaint');
    expect(detailAreasModeOf(info, true, TWO)).toBe('inpaint');
  });
});

describe('the request of a pass that carries pictures', () => {
  it('a refine carries both references of a frame made with two', () => {
    const info = model([WITH_REFS]);
    const carried = carriedBy(info, 'img2img-refs', TWO);
    expect(refineRequest(FRAME, 'img2img-refs', 'detail', carried)).toMatchObject({
      refs: ['frm_0000000002', 'ast_0000000003'],
      init: FRAME.id,
      asVersion: true,
    });
    expect(carried.left).toBe(0);
  });

  it('detail areas carry them with the mask', () => {
    const carried = carriedBy(model([MASKED]), 'inpaint', TWO);
    expect(detailAreasRequest(FRAME, 'inpaint', { mask: 'ast_0000000009', carried })).toMatchObject(
      { refs: TWO.refs, mask: 'ast_0000000009', init: FRAME.id },
    );
  });

  it('sends no more than the mode takes, and counts the rest as left out', () => {
    const one = model([
      { ...WITH_REFS, inputs: { ...WITH_REFS.inputs, refs: { min: 0, max: 1 } } },
    ]);
    const carried = carriedBy(one, 'img2img-refs', TWO);
    expect(refineRequest(FRAME, 'img2img-refs', 'detail', carried).refs).toEqual([
      'frm_0000000002',
    ]);
    expect(carried.left).toBe(1);
  });

  it('goes without them on a mode that takes none, saying how many it left out', () => {
    const carried = carriedBy(model([PLAIN]), 'img2img', TWO);
    const request = refineRequest(FRAME, 'img2img', 'detail', carried);
    expect(request).not.toHaveProperty('refs');
    expect(request).not.toHaveProperty('images');
    expect(carried.left).toBe(2);
  });

  it('is today’s request for a frame made with no pictures', () => {
    const request = refineRequest(
      FRAME,
      'img2img',
      'detail',
      carriedBy(model([PLAIN]), 'img2img', { refs: [], images: {} }),
    );
    expect(request).toEqual(refineRequest(FRAME, 'img2img', 'detail'));
  });

  it('runs in the mask mode over a whole-frame mask when the image-to-image mode takes none', () => {
    const plain: ModelModeInfo = { ...PLAIN, inputs: { ...PLAIN.inputs, strength: 0.9 } };
    const plan = refinePlanOf(model([plain, MASKED]), TWO);
    expect(plan).toMatchObject({ mode: 'inpaint', whole: { strength: 0.8 } });
    const request = plan && refineRequestOf(FRAME, plan, 'detail', 'ast_0000000009');
    expect(request).toMatchObject({
      mode: 'inpaint',
      profile: 'detail',
      init: FRAME.id,
      mask: 'ast_0000000009',
      refs: TWO.refs,
      detail: { strength: 0.8 },
      asVersion: true,
    });
  });

  it('keeps the plain refine when no pictures, a mode that takes them, or no mask mode takes them', () => {
    expect(refinePlanOf(model([PLAIN, MASKED]), NO_PICTURES)).toEqual({
      mode: 'img2img',
      carried: { left: 0 },
    });
    expect(refinePlanOf(model([WITH_REFS, MASKED]), TWO)?.whole).toBeUndefined();
    expect(refinePlanOf(model([PLAIN, EDIT]), TWO)).toMatchObject({
      mode: 'img2img',
      carried: { left: 2 },
    });
    expect(refinePlanOf(model([PLAIN, EDIT]), TWO)?.whole).toBeUndefined();
  });

  it('carries a named picture only on the input the mode names', () => {
    const named: FramePictures = {
      refs: [],
      images: { control: ['frm_0000000005'], style: ['frm_0000000006'] },
    };
    const carried = carriedBy(model([CONTROLLED]), 'control', named);
    expect(carried.images).toEqual({ control: ['frm_0000000005'] });
    expect(carried.left).toBe(1);
  });
});
