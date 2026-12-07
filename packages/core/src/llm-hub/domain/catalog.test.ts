import { describe, expect, it } from 'vitest';

import {
  ALLOWED_AUTHORS,
  CURATED_REPOS,
  curatedOf,
  isTrustedAuthor,
  isUsableRepo,
  orderRepos,
  paramsLabel,
} from './catalog.ts';

describe('the shortlist', () => {
  it('is in the user’s order, Qwen3.5-4B first', () => {
    expect(CURATED_REPOS.map((one) => one.repo)[0]).toBe('unsloth/Qwen3.5-4B-GGUF');
  });

  it.each([
    ['unsloth/Qwen3.5-4B-GGUF', { order: 0 }],
    ['UNSLOTH/qwen3.5-9b-gguf', { order: 1 }],
    ['unsloth/gemma-4-12b-it-GGUF', { order: 6 }],
    ['bartowski/Qwen_Qwen3-4B-GGUF', undefined],
  ])('places %s', (repo, place) => {
    expect(curatedOf(repo)).toEqual(place);
  });
});

describe('the allow-list', () => {
  it('names the seven authors and ignores case', () => {
    expect(ALLOWED_AUTHORS).toHaveLength(7);
    expect(isTrustedAuthor('Unsloth')).toBe(true);
    expect(isTrustedAuthor('qwen')).toBe(true);
    expect(isTrustedAuthor('someone-else')).toBe(false);
  });
});

describe('isUsableRepo', () => {
  const repo = (over: Partial<Parameters<typeof isUsableRepo>[0]> = {}) => ({
    siblings: [{ path: 'm-Q4_K_M.gguf' }],
    ...over,
  });

  it.each([
    ['a plain repo', repo(), true],
    ['a projector-only repo', repo({ gguf: { architecture: 'clip' } }), false],
    [
      'a repo whose files hold no .gguf',
      repo({ siblings: [{ path: 'model.safetensors' }] }),
      false,
    ],
    ['a list that gives no files', repo({ siblings: [] }), true],
    ['an upper-case extension', repo({ siblings: [{ path: 'M.GGUF' }] }), true],
  ])('%s', (_name, input, expected) => {
    expect(isUsableRepo(input)).toBe(expected);
  });
});

describe('orderRepos', () => {
  it('puts the shortlist first in its own order, then the rest by downloads, ties by arrival', () => {
    const repos = [
      { id: 'a/low', downloads: 5 },
      { id: 'unsloth/Qwen3.5-9B-GGUF', downloads: 1 },
      { id: 'b/high', downloads: 900 },
      { id: 'unsloth/Qwen3.5-4B-GGUF', downloads: 2 },
      { id: 'c/low', downloads: 5 },
    ];
    expect(orderRepos(repos).map((one) => one.id)).toEqual([
      'unsloth/Qwen3.5-4B-GGUF',
      'unsloth/Qwen3.5-9B-GGUF',
      'b/high',
      'a/low',
      'c/low',
    ]);
  });
});

describe('paramsLabel', () => {
  it.each([
    ['4B', 4_300_000_000, '4B'],
    [undefined, 4_020_000_000, '4B'],
    [undefined, 8_190_000_000, '8.2B'],
    [undefined, 600_000_000, '600M'],
    [undefined, 1_000, '1M'],
    [undefined, undefined, undefined],
    [undefined, 0, undefined],
  ])('params label from %s and %s is %s', (sizeLabel, total, expected) => {
    expect(paramsLabel(sizeLabel, total)).toBe(expected);
  });
});
