import { describe, expect, it } from 'vitest';

import { qwenImage21Manifest } from './fixtures/qwen-image-2-1.ts';
import { ManifestSchema, MAX_CFG, MAX_STEPS } from './manifest.ts';
import { GenerationRequestSchema } from './request.ts';
import { validateRequest } from './request-check.ts';

import type { GenerationRequest } from './request.ts';

const manifest = ManifestSchema.parse(qwenImage21Manifest);

const BASE: GenerationRequest = {
  projectId: 'prj_0123456789',
  threadId: 'thr_abcdefghjk',
  model: 'qwen-image-2.1',
  mode: 't2i',
  prompt: 'a woman in a fur coat',
};

function codes(change: Partial<GenerationRequest>): string[] {
  const request = GenerationRequestSchema.parse({ ...BASE, ...change });
  return validateRequest(request, manifest).map((i) => i.code);
}

describe('validateRequest', () => {
  it('accepts every request the manifest allows', () => {
    const accepted: [string, Partial<GenerationRequest>][] = [
      ['plain t2i', {}],
      ['edit with one ref', { mode: 'edit', refs: ['frm_0000000001'] }],
      [
        'ref with ten refs',
        { mode: 'ref', refs: Array.from({ length: 10 }, () => 'ast_0000000001' as const) },
      ],
      [
        'img2img with init and strength',
        { mode: 'img2img', init: 'frm_0000000001', strength: 0.4 },
      ],
      [
        'a declared profile and an explicit size',
        { profile: 'detail', aspect: { width: 2048, height: 1024 } },
      ],
      ['a ratio', { aspect: '4:5' }],
      ['advanced inside the ranges', { advanced: { steps: 60, cfg: 1 } }],
      ['a cfg of 0, below the slider range', { advanced: { cfg: 0 } }],
      ['a cfg above the slider range, up to the engine bound', { advanced: { cfg: MAX_CFG } }],
      ['steps above the slider range, up to the engine bound', { advanced: { steps: MAX_STEPS } }],
      [
        'LoRAs within max and range',
        { loras: [{ name: 'a.safetensors' }, { name: 'b.safetensors', strength: -2 }] },
      ],
    ];
    for (const [kind, change] of accepted) {
      expect(codes(change), kind).toEqual([]);
    }
  });

  it('rejects each request the manifest refuses, with the code of its fault', () => {
    const rejected: [string, Partial<GenerationRequest>, string[]][] = [
      ['another model', { model: 'krea-2-turbo' }, ['model-mismatch']],
      ['an unknown mode', { mode: 'inpaint' }, ['unknown-mode']],
      ['edit without refs', { mode: 'edit' }, ['refs-count']],
      [
        'eleven refs',
        { mode: 'edit', refs: Array.from({ length: 11 }, () => 'frm_0000000001' as const) },
        ['refs-count'],
      ],
      ['refs on t2i', { refs: ['frm_0000000001'] }, ['refs-count']],
      ['img2img without init', { mode: 'img2img' }, ['init-missing']],
      [
        'init and strength on t2i',
        { init: 'frm_0000000001', strength: 0.5 },
        ['init-not-taken', 'strength-not-taken'],
      ],
      [
        'a mask on img2img',
        { mode: 'img2img', init: 'frm_0000000001', mask: 'ast_0000000001' },
        ['mask-not-taken'],
      ],
      ['an empty prompt', { prompt: '  ' }, ['prompt-missing']],
      ['an unknown profile', { profile: 'turbo' }, ['unknown-profile']],
      ['a size over the limit', { aspect: { width: 4096, height: 1024 } }, ['size-out-of-limits']],
      ['a size under the limit', { aspect: { width: 128, height: 1024 } }, ['size-out-of-limits']],
      [
        'an area beside an exact size',
        { size: 1024, aspect: { width: 512, height: 512 } },
        ['size-with-explicit-aspect'],
      ],
      [
        'steps over the engine bound',
        { advanced: { steps: MAX_STEPS + 1 } },
        ['advanced-out-of-range'],
      ],
      ['an undeclared sampler', { advanced: { sampler: 'dpmpp_2m' } }, ['advanced-not-taken']],
      [
        'five LoRAs',
        { loras: Array.from({ length: 5 }, (_v, i) => ({ name: `${String(i)}.safetensors` })) },
        ['loras-too-many'],
      ],
      [
        'a LoRA strength out of range',
        { loras: [{ name: 'a.safetensors', strength: 2.5 }] },
        ['lora-strength-out-of-range'],
      ],
    ];
    for (const [kind, change, expected] of rejected) {
      expect(codes(change), kind).toEqual(expected);
    }
  });

  it('holds a model whose cfg range has min = max to that one value', () => {
    const fixed = ManifestSchema.parse({
      ...manifest,
      advanced: { ...manifest.advanced, cfg: [1, 1, 0.1] },
    });
    const check = (cfg: number): string[] =>
      validateRequest(GenerationRequestSchema.parse({ ...BASE, advanced: { cfg } }), fixed).map(
        (i) => i.code,
      );
    expect(check(1)).toEqual([]);
    expect(check(2)).toEqual(['advanced-out-of-range']);
  });

  it('refuses a frame past the pixel count the makers state, naming the largest square, and a model with none takes it', () => {
    const area = ManifestSchema.parse({
      ...manifest,
      limits: { minSide: 256, maxSide: 2752, multipleOf: 16, maxPixels: 4_300_800 },
    });
    const check = (width: number, height: number, on = area) =>
      validateRequest(GenerationRequestSchema.parse({ ...BASE, aspect: { width, height } }), on);
    expect(check(2752, 1548)).toEqual([]);
    const refused = check(2752, 2752);
    expect(refused.map((i) => i.code)).toEqual(['size-out-of-limits']);
    expect(refused[0]?.message).toContain('4300800');
    expect(refused[0]?.message).toContain('2073');
    expect(check(2048, 2048, manifest)).toEqual([]);
  });

  it('points a LoRA issue at its index', () => {
    const request = GenerationRequestSchema.parse({
      ...BASE,
      loras: [{ name: 'a.safetensors' }, { name: 'b.safetensors', strength: 9 }],
    });
    expect(validateRequest(request, manifest)[0]?.path).toEqual(['loras', 1, 'strength']);
  });

  it('rejects LoRAs on a model that takes none', () => {
    const noLoras = ManifestSchema.parse({ ...manifest, loras: undefined });
    const request = GenerationRequestSchema.parse({ ...BASE, loras: [{ name: 'a.safetensors' }] });
    expect(validateRequest(request, noLoras).map((i) => i.code)).toEqual(['loras-not-taken']);
  });

  it('lets a mode that takes no text leave the prompt empty', () => {
    const styled = ManifestSchema.parse({
      ...manifest,
      modes: {
        style: { label: 'Style', images: { style: { min: 1, max: 1 } }, prompt: 'optional' },
      },
    });
    const request = GenerationRequestSchema.parse({
      ...BASE,
      mode: 'style',
      prompt: '',
      images: { style: ['frm_0000000001'] },
    });
    expect(validateRequest(request, styled)).toEqual([]);
  });

  it('accepts a mode of the adapter’s own (modes are open)', () => {
    const stub = ManifestSchema.parse({
      ...manifest,
      id: 'stub',
      engine: 'stub',
      modes: { scribble: { label: 'Scribble', init: true } },
    });
    const request = GenerationRequestSchema.parse({
      ...BASE,
      model: 'stub',
      mode: 'scribble',
      init: 'ast_0000000001',
    });
    expect(validateRequest(request, stub)).toEqual([]);
  });

  it('takes an empty prompt for an area edit, and refuses remove areas in a mode with no mask', () => {
    const area = ManifestSchema.parse({
      ...manifest,
      modes: { ...manifest.modes, fix: { label: 'Fix', init: true, mask: true } },
    });
    const check = (change: Partial<GenerationRequest>): string[] =>
      validateRequest(GenerationRequestSchema.parse({ ...BASE, ...change }), area).map(
        (found) => found.code,
      );
    const edit = {
      mode: 'fix',
      init: 'frm_0000000001',
      mask: 'ast_0000000001',
      prompt: '',
    } as const;

    expect(check(edit)).toEqual([]);
    expect(check({ ...edit, remove: {} })).toEqual([]);
    expect(check({ ...edit, mask: undefined })).toEqual(['prompt-missing', 'mask-missing']);
    expect(check({ remove: {} })).toEqual(['remove-not-taken']);
  });

  it('takes the mask of detail areas in a mode with a start image, and refuses them without a start image or a mask', () => {
    const area = {
      init: 'frm_0000000001',
      mask: 'ast_0000000001',
      detail: { strength: 0.4 },
    } as const;

    expect(codes({ mode: 'img2img', ...area })).toEqual([]);
    expect(codes({ detail: {} })).toEqual(['detail-not-taken']);
    expect(codes({ mode: 'img2img', init: area.init, detail: {} })).toEqual(['mask-missing']);
  });
});
