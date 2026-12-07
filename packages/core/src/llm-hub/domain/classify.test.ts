import { describe, expect, it } from 'vitest';

import { UNKNOWN_FACET, familyOf, makerOf } from './classify.ts';

describe('the maker and the family of a GGUF model', () => {
  it('names the maker by the owner of the base model, spelled as the catalog does, else by the family', () => {
    expect(makerOf({ repo: 'unsloth/x', baseModel: 'google/gemma-4' })).toBe('Google');
    expect(makerOf({ repo: 'unsloth/x', baseModel: 'someone/Tune-7B' })).toBe('someone');
    expect(makerOf({ repo: 'Qwen/x', architecture: 'qwen3moe' })).toBe('Qwen');
    expect(makerOf({ repo: 'a/b' })).toBe(UNKNOWN_FACET);
  });

  it('maps an architecture to its family by prefix, refines `llama` by the owner, and keeps an unknown one as written', () => {
    expect(familyOf({ repo: 'a/b', architecture: 'qwen3moe' })).toBe('Qwen');
    expect(familyOf({ repo: 'a/b', architecture: 'llama' })).toBe('Llama');
    expect(familyOf({ repo: 'a/b', architecture: 'llama', baseModel: 'mistralai/Nemo' })).toBe(
      'Mistral',
    );
    expect(familyOf({ repo: 'a/b', architecture: 'rwkv6' })).toBe('rwkv6');
    expect(familyOf({ repo: 'a/b' })).toBeUndefined();
  });
});
