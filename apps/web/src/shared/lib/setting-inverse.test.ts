import { describe, expect, it } from 'vitest';

import { inversePatch, samePatch } from './setting-inverse.ts';

const SETTINGS = {
  memory: { autoLoad: { diffusion: true, llm: false }, idleOutMinutes: 30 },
  models: { params: { 'm-1': { steps: 20 } }, variants: {} },
  paths: { gallery: 'D:/g' },
};

describe('the inverse of a settings patch', () => {
  it('reads each key the patch names from the cache and nothing else', () => {
    expect(inversePatch(SETTINGS, { memory: { autoLoad: { diffusion: false } } })).toEqual({
      memory: { autoLoad: { diffusion: true } },
    });
  });

  it('takes an absent value as null, or as the one the site names', () => {
    expect(inversePatch(SETTINGS, { models: { params: { 'm-2': { steps: 8 } } } })).toEqual({
      models: { params: { 'm-2': { steps: null } } },
    });
    expect(inversePatch(SETTINGS, { paths: { engine: 'E:/e' } }, '')).toEqual({
      paths: { engine: '' },
    });
  });

  it('keeps a null or an array patch value as one leaf', () => {
    expect(inversePatch(SETTINGS, { models: { params: { 'm-1': null } } })).toEqual({
      models: { params: { 'm-1': { steps: 20 } } },
    });
  });

  it('tells a patch that changes nothing', () => {
    const patch = { memory: { idleOutMinutes: 30 } };
    expect(samePatch(inversePatch(SETTINGS, patch), patch)).toBe(true);
  });
});
