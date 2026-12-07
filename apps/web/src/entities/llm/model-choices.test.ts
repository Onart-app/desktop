import { describe, expect, it } from 'vitest';

import { modelChoices, soleModel } from './model-choices.ts';

describe('modelChoices', () => {
  it('keeps a stored model the server no longer lists first, and offers the listed ids as the server gave them', () => {
    expect(modelChoices('old-one', ['qwen3.5-9b', 'gemma-3-12b'])).toEqual([
      'old-one',
      'qwen3.5-9b',
      'gemma-3-12b',
    ]);
    expect(modelChoices('gemma-3-12b', ['qwen3.5-9b', 'gemma-3-12b'])).toEqual([
      'qwen3.5-9b',
      'gemma-3-12b',
    ]);
    expect(modelChoices(undefined, ['qwen3.5-9b'])).toEqual(['qwen3.5-9b']);
  });
});

describe('soleModel', () => {
  it('chooses the one model a server lists unless it already is the stored one', () => {
    expect(soleModel(undefined, ['solo'])).toBe('solo');
    expect(soleModel('dropped', ['solo'])).toBe('solo');
    expect(soleModel('solo', ['solo'])).toBeNull();
    expect(soleModel(undefined, ['a', 'b'])).toBeNull();
    expect(soleModel('old', [])).toBeNull();
  });
});
