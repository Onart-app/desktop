import { describe, expect, it } from 'vitest';

import { otherModelRequest, retargetRequest } from './request-retarget.ts';

import type { ModelInfo, ModelModeInfo } from './model-info.ts';
import type { StoredGenerationRequest } from './request.ts';

const TEXT: ModelModeInfo = {
  name: 'text',
  label: 'Text',
  inputs: { refs: null, init: false, mask: false },
};
const EDIT: ModelModeInfo = {
  name: 'edit',
  label: 'Edit',
  inputs: { refs: { min: 1, max: 3 }, init: false, mask: false, size: 'firstRef', grid: 16 },
};
const INIT: ModelModeInfo = {
  name: 'img2img',
  label: 'Image to image',
  inputs: { refs: null, init: true, mask: false, strength: 0.6 },
};

/** A model that offers everything; each test narrows what it lacks. */
const model = (own: Partial<ModelInfo> = {}): ModelInfo => ({
  id: 'other',
  name: 'Other',
  engine: 'comfy',
  modes: [TEXT, EDIT, INIT],
  profiles: [
    { name: 'sketch', label: 'Sketch', longSide: 768, steps: 10, cfg: 1, cfgWithNegative: 3 },
    {
      name: 'standard',
      label: 'Standard',
      longSide: 1024,
      steps: 25,
      cfg: 1,
      cfgWithNegative: 3,
      default: true,
    },
  ],
  aspects: ['1:1'],
  steps: { min: 4, max: 60 },
  cfg: { min: 1, max: 8, step: 0.5 },
  samplers: ['euler', 'dpmpp_2m'],
  schedulers: ['simple'],
  limits: { minSide: 256, maxSide: 2048 },
  supports: { loras: true, negative: true, transparent: true },
  ...own,
});

const STORED: StoredGenerationRequest = {
  projectId: 'prj_a',
  threadId: 'thr_a',
  author: 'agent:x',
  model: 'first',
  mode: 'text',
  prompt: 'a fox',
  style: 'ink',
  negative: 'blurry',
  profile: 'detail',
  size: 1024,
  advanced: { steps: 40, cfg: 4, sampler: 'er_sde', scheduler: 'beta', params: { shift: 3 } },
  loras: [{ name: 'ink', strength: 0.8 }],
  transparent: true,
};

/** What retargeting gives, or a failure of the test. */
const fitted = (stored: StoredGenerationRequest, target: ModelInfo) => {
  const result = retargetRequest(stored, target);
  if (!result.ok) {
    throw new Error(`refused: ${result.issues.map((one) => one.code).join(', ')}`);
  }
  return result;
};

const NO_SUPPORT = { loras: false, negative: false, transparent: false };

/** A request with nothing but what `patch` sets, so a drop stands alone. */
const bare = (patch: object): StoredGenerationRequest => ({
  projectId: 'prj_a',
  threadId: 'thr_a',
  model: 'first',
  mode: 'text',
  prompt: 'a fox',
  ...patch,
});

describe('retargetRequest drops', () => {
  it.each([
    ['profile', { profile: 'detail' }],
    ['steps', { advanced: { steps: 99 } }],
    ['cfg', { advanced: { cfg: 20 } }],
    ['sampler', { advanced: { sampler: 'nope' } }],
    ['scheduler', { advanced: { scheduler: 'nope' } }],
    ['params', { advanced: { params: { a: 1 } } }],
  ])('names %s when the target offers no such value', (field, patch) => {
    expect(fitted(bare(patch), model()).dropped).toEqual([field]);
  });

  it.each([
    ['loras', { loras: [{ name: 'x' }] }],
    ['negative', { negative: 'bad' }],
    ['transparent', { transparent: true }],
  ])('names %s when the target has none, and leaves it out', (field, patch) => {
    const result = fitted(bare(patch), model({ supports: NO_SUPPORT }));

    expect(result.dropped).toEqual([field]);
    expect(result.request).not.toHaveProperty(field);
  });

  it('keeps what the target offers, and leaves out a value its profile already has', () => {
    const stored = {
      ...STORED,
      profile: 'sketch',
      advanced: { steps: 10, cfg: 2, sampler: 'dpmpp_2m', scheduler: 'simple' },
    } as StoredGenerationRequest;

    const result = fitted(stored, model());

    expect(result.dropped).toEqual([]);
    expect(result.request.profile).toBe('sketch');
    expect(result.request.advanced).toEqual({ cfg: 2, sampler: 'dpmpp_2m', scheduler: 'simple' });
    expect(result.request.loras).toEqual([{ name: 'ink', strength: 0.8 }]);
  });

  it('fits a size outside the limits and names it', () => {
    const tall = fitted({ ...STORED, size: 4096 }, model());
    expect(tall.request.size).toBe(2048);
    expect(tall.dropped).toContain('size');

    const exact = fitted(
      {
        ...STORED,
        size: undefined,
        aspect: { width: 4096, height: 2048 },
      },
      model(),
    );
    expect(exact.request.aspect).toEqual({ width: 2048, height: 1024 });
    expect(exact.dropped).toContain('size');

    expect(fitted(STORED, model()).dropped).not.toContain('size');
  });

  it('fits a size into the pixel count of the target too, the shape kept', () => {
    const area = model({ limits: { minSide: 256, maxSide: 2752, maxPixels: 4_300_800 } });
    const exact = fitted({ ...STORED, size: 4096, aspect: { width: 4096, height: 2304 } }, area);
    expect(exact.request.aspect).toEqual({ width: 2752, height: 1548 });
    expect(exact.request.size).toBe(2073);
    expect(exact.dropped).toContain('size');
  });

  it('names a strength the chosen mode takes none of', () => {
    const stored = {
      ...STORED,
      mode: 'edit',
      refs: ['frm_a'],
      strength: 0.5,
    } as StoredGenerationRequest;

    const result = fitted(stored, model());

    expect(result.request.mode).toBe('edit');
    expect(result.dropped).toContain('strength');
    expect(result.request).not.toHaveProperty('strength');
  });
});

describe('retargetRequest modes', () => {
  it('takes the text mode when there are no pictures, whatever the stored mode was', () => {
    const result = fitted({ ...STORED, mode: 'weird' }, model({ modes: [EDIT, TEXT] }));
    expect(result.request.mode).toBe('text');
  });

  it('takes the mode that accepts the pictures, its own name first', () => {
    const other: ModelModeInfo = {
      name: 'repaint',
      label: 'Repaint',
      inputs: { refs: { min: 1, max: 1 }, init: false, mask: false },
    };
    const stored = { ...STORED, mode: 'edit', refs: ['frm_a'] } as StoredGenerationRequest;

    expect(fitted(stored, model({ modes: [other, EDIT] })).request.mode).toBe('edit');
    expect(fitted(stored, model({ modes: [TEXT, other] })).request.mode).toBe('repaint');
    expect(
      fitted({ ...stored, mode: 'img2img', refs: undefined, init: 'frm_a' }, model()).request.mode,
    ).toBe('img2img');
  });

  it('refuses with issues, and sends nothing, when no mode takes the pictures', () => {
    const stored = {
      ...STORED,
      mode: 'edit',
      refs: ['frm_a'],
      mask: 'ast_m',
    } as StoredGenerationRequest;

    const result = retargetRequest(stored, model({ modes: [TEXT] }));

    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? [] : result.issues.map((one) => one.code).toSorted()).toEqual([
      'mask-not-taken',
      'refs-count',
    ]);
  });

  it('keeps the mask mode for an area edit with no prompt, and still refuses a blank request with no mask', () => {
    const area: ModelModeInfo = {
      name: 'inpaint',
      label: 'Edit an area',
      inputs: { refs: null, init: true, mask: true },
    };
    const stored = {
      ...STORED,
      mode: 'inpaint',
      prompt: '',
      init: 'frm_a',
      mask: 'ast_m',
    } as StoredGenerationRequest;

    expect(fitted(stored, model({ modes: [TEXT, INIT, area] })).request.mode).toBe('inpaint');

    const blank = retargetRequest({ ...stored, mask: undefined }, model({ modes: [TEXT, INIT] }));
    expect(blank.ok ? [] : blank.issues.map((one) => one.code)).toEqual(['prompt-missing']);
  });

  it('refuses a combination no single mode takes', () => {
    const stored = {
      ...STORED,
      mode: 'edit',
      refs: ['frm_a'],
      init: 'frm_b',
    } as StoredGenerationRequest;

    const result = retargetRequest(stored, model());

    expect(result.ok ? [] : result.issues.map((one) => one.code)).toEqual(['unknown-mode']);
  });
});

describe('otherModelRequest', () => {
  it('asks the frame again: its project, thread and seed, `of` the frame, no author', () => {
    const frame = { id: 'frm_src', projectId: 'prj_b', threadId: 'thr_b', seed: 77 } as const;
    const stored = {
      ...STORED,
      force: true,
      of: 'frm_old',
      seeds: { count: 4 },
    } as StoredGenerationRequest;

    const result = otherModelRequest(frame, stored, model());

    expect(result.ok ? result.request : undefined).toMatchObject({
      model: 'other',
      projectId: 'prj_b',
      threadId: 'thr_b',
      seeds: [77],
      of: 'frm_src',
    });
    const request = result.ok ? result.request : {};
    expect(request).not.toHaveProperty('author');
    expect(request).not.toHaveProperty('force');
  });
});
