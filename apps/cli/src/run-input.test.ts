import { describe, expect, it } from 'vitest';

import { inferMode, parseAspect, parseLoraSpec, parseSeeds } from './run-input.ts';

import type { ModelModeInfo } from '@onart/contracts';

describe('parseSeeds', () => {
  it('reads one seed, a list, an inclusive range and a count of random ones', () => {
    expect(parseSeeds('42', undefined)).toEqual([42]);
    expect(parseSeeds('1,2,3', undefined)).toEqual([1, 2, 3]);
    expect(parseSeeds('10-13', undefined)).toEqual({ from: 10, to: 13 });
    expect(parseSeeds(undefined, 4)).toEqual({ count: 4 });
    expect(parseSeeds(undefined, undefined)).toBeUndefined();
  });

  it.each([
    ['x', undefined],
    ['1,,2', undefined],
    ['-3', undefined],
    ['13-10', undefined],
    ['0-100000', undefined],
    ['5', 2],
    [undefined, 1000],
  ])('refuses %j with count %j', (spec, count) => {
    expect(() => parseSeeds(spec, count)).toThrow(RangeError);
  });
});

describe('parseAspect', () => {
  it('reads a ratio, a size and a width with a height', () => {
    expect(parseAspect({ aspect: '4:5' })).toBe('4:5');
    expect(parseAspect({ aspect: '1024x768' })).toEqual({ width: 1024, height: 768 });
    expect(parseAspect({ width: 640, height: 480 })).toEqual({ width: 640, height: 480 });
    expect(parseAspect({})).toBeUndefined();
  });

  it.each([{ aspect: 'wide' }, { aspect: '0:1' }, { width: 640 }, { aspect: '1:1', height: 5 }])(
    'refuses %j',
    (flags) => {
      expect(() => parseAspect(flags)).toThrow(RangeError);
    },
  );
});

describe('inferMode', () => {
  it('follows the images: init, then references, then plain text', () => {
    expect(inferMode({ hasInit: true, refCount: 2 })).toBe('img2img');
    expect(inferMode({ hasInit: false, refCount: 1 })).toBe('edit');
    expect(inferMode({ hasInit: false, refCount: 0 })).toBe('t2i');
  });

  it('names the area edit for a mask when the modes were not read, and keeps image-to-image where they were read and have none', () => {
    expect(inferMode({ hasInit: true, hasMask: true, refCount: 0 })).toBe('inpaint');
    expect(inferMode({ hasInit: true, hasMask: true, refCount: 0, modes: [] })).toBe('img2img');
  });

  it('picks by what the model’s modes take, whatever they are called', () => {
    const mode = (name: string, inputs: Partial<ModelModeInfo['inputs']>): ModelModeInfo => ({
      name,
      label: name,
      inputs: { refs: null, init: false, mask: false, ...inputs },
    });
    const modes = [
      mode('draw', {}),
      mode('inspire', { refs: { min: 1, max: 3 } }),
      mode('rework', { refs: { min: 1, max: 3 }, size: 'firstRef' }),
      mode('tint', { init: true }),
      mode('fix', { init: true, mask: true, size: 'init' }),
    ];
    expect(inferMode({ hasInit: false, refCount: 0, modes })).toBe('draw');
    expect(inferMode({ hasInit: false, refCount: 2, modes })).toBe('rework');
    expect(inferMode({ hasInit: true, refCount: 0, modes })).toBe('tint');
    expect(inferMode({ hasInit: true, hasMask: true, refCount: 0, modes })).toBe('fix');
    expect(inferMode({ hasInit: false, refCount: 2, modes: modes.slice(0, 2) })).toBe('inspire');
  });

  it('goes to the mode that takes the named pictures brought, by their names (--image)', () => {
    const mode = (name: string, images: { name: string; min: number; max: number }[]) =>
      ({
        name,
        label: name,
        inputs: { refs: null, init: false, mask: false, ...(images.length > 0 ? { images } : {}) },
      }) as ModelModeInfo;
    const modes = [
      mode('draw', []),
      mode('pose', [{ name: 'control', min: 1, max: 1 }]),
      mode('both', [
        { name: 'control', min: 1, max: 1 },
        { name: 'style', min: 1, max: 1 },
      ]),
    ];
    expect(inferMode({ hasInit: false, refCount: 0, names: ['control'], modes })).toBe('pose');
    expect(inferMode({ hasInit: false, refCount: 0, names: ['control', 'style'], modes })).toBe(
      'both',
    );
    expect(inferMode({ hasInit: false, refCount: 0, modes })).toBe('draw');
  });

  it('stays on a mode the model has when no mode takes a picture name, so the refusal names the picture', () => {
    const only = [
      {
        name: 'pose',
        label: 'pose',
        inputs: {
          refs: null,
          init: false,
          mask: false,
          images: [{ name: 'control', min: 1, max: 1 }],
        },
      },
    ] as ModelModeInfo[];
    expect(inferMode({ hasInit: false, refCount: 0, names: ['sketch'], modes: only })).toBe('pose');
  });
});

describe('parseLoraSpec', () => {
  it('reads a name with an optional strength after the last colon', () => {
    expect(parseLoraSpec('style\\ink.safetensors')).toEqual({ name: 'style\\ink.safetensors' });
    expect(parseLoraSpec('style/ink:0.8')).toEqual({ name: 'style/ink', strength: 0.8 });
    expect(parseLoraSpec(' ink : -0.5 ')).toEqual({ name: 'ink', strength: -0.5 });
    expect(parseLoraSpec('ink:0')).toEqual({ name: 'ink', strength: 0 });
  });

  it.each([[''], [':0.8'], ['ink:'], ['ink:strong'], ['ink:1e999']])('refuses %j', (spec) => {
    expect(() => parseLoraSpec(spec)).toThrow(RangeError);
  });
});
