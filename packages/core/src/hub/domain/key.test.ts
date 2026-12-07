import { describe, expect, it } from 'vitest';

import { needsKeyField } from './key.ts';

import type { KeySet } from './key.ts';

const NONE: KeySet = () => false;
const ALL: KeySet = () => true;
const CIVITAI = 'civitai/7001';
const HF = 'org/model';

describe('needsKeyField', () => {
  it('shows the Civitai key row while no key is stored and locks only a model Civitai refused', () => {
    expect(needsKeyField({ id: CIVITAI, gated: false }, NONE)).toEqual({ needsKey: 'civitai' });
    expect(needsKeyField({ id: CIVITAI, gated: false }, undefined)).toEqual({
      needsKey: 'civitai',
    });
    expect(needsKeyField({ id: CIVITAI, gated: false }, NONE, ['civitai/1'])).toEqual({
      needsKey: 'civitai',
    });
    expect(needsKeyField({ id: CIVITAI, gated: false }, NONE, [CIVITAI])).toEqual({
      needsKey: 'civitai',
      keyLocked: true,
    });
  });

  it('gives neither the row nor the lock once the Civitai key is stored', () => {
    expect(needsKeyField({ id: CIVITAI, gated: false }, ALL, [CIVITAI])).toEqual({});
  });

  it('gives a gated Hugging Face repo the row and the lock together until its token is stored, an open one neither', () => {
    expect(needsKeyField({ id: HF, gated: true }, NONE)).toEqual({
      needsKey: 'huggingface',
      keyLocked: true,
    });
    expect(needsKeyField({ id: HF, gated: true }, ALL)).toEqual({});
    expect(needsKeyField({ id: HF, gated: false }, NONE)).toEqual({});
  });
});
