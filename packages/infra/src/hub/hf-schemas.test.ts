import { describe, expect, it } from 'vitest';

import {
  HubRepoRawSchema,
  LlmRepoRawSchema,
  repoFromDetail,
  repoFromListItem,
} from './hf-schemas.ts';

const HASH = 'ab'.repeat(32);

describe('repoFromListItem', () => {
  it.each([
    ['a string', 'x'],
    ['no id', { author: 'a' }],
    ['an id without an owner', { id: 'solo' }],
    ['a dot segment', { id: 'a/..' }],
    ['a long segment', { id: `a/${'b'.repeat(97)}` }],
  ])('skips %s', (_name, item) => {
    expect(repoFromListItem(item)).toBeUndefined();
  });

  it('takes the owner as author, zero counts and no gate when the item says little', () => {
    expect(repoFromListItem({ id: 'alice/ink' })).toEqual({
      id: 'alice/ink',
      author: 'alice',
      likes: 0,
      downloads: 0,
      tags: [],
      gated: false,
      widget: [],
      siblings: [],
    });
  });

  it.each([
    ['gated: auto', { gated: 'auto' }, true],
    ['gated: manual', { gated: 'manual' }, true],
    ['gated: true', { gated: true }, true],
    ['private', { private: true }, true],
    ['disabled', { disabled: true }, true],
    ['gated: false', { gated: false }, false],
    ['gated: an empty string', { gated: '' }, false],
  ])('reads %s as gated = %s', (_name, extra, gated) => {
    expect(repoFromListItem({ id: 'alice/ink', ...extra })?.gated).toBe(gated);
  });

  it('keeps the LFS size and lowercases its hash, and prefers lfs.sha256 over lfs.oid', () => {
    const repo = repoFromListItem({
      id: 'alice/ink',
      siblings: [
        {
          rfilename: 'a.safetensors',
          size: 134,
          lfs: { sha256: HASH.toUpperCase(), oid: 'c'.repeat(64), size: 99 },
        },
        { rfilename: 'b.safetensors', size: 7, lfs: { oid: 'c'.repeat(64) } },
        { rfilename: 'c.safetensors', lfs: { sha256: 'not a hash', size: -4 } },
        { rfilename: '' },
        null,
      ],
    });

    expect(repo?.siblings).toEqual([
      { path: 'a.safetensors', bytes: 99, sha256: HASH },
      { path: 'b.safetensors', bytes: 7, sha256: 'c'.repeat(64) },
      { path: 'c.safetensors' },
    ]);
  });

  it('reads the card: licence, instance prompt, widget prompts and pictures; empty strings are absent', () => {
    const repo = repoFromListItem({
      id: 'alice/ink',
      cardData: {
        license: 'other',
        license_link: '',
        instance_prompt: '',
        widget: [
          { text: '-', output: { url: 'https://huggingface.co/x.png' } },
          { text: 'a cat' },
          3,
        ],
      },
    });

    expect(repo?.license).toBe('other');
    expect(repo).not.toHaveProperty('licenseLink');
    expect(repo).not.toHaveProperty('instancePrompt');
    expect(repo?.widget).toEqual([
      { prompt: '-', image: 'https://huggingface.co/x.png' },
      { prompt: 'a cat' },
      {},
    ]);
  });

  it('ignores a commit that is not 40 hex and a pipeline tag that is not text', () => {
    const repo = repoFromListItem({ id: 'alice/ink', sha: 'main', pipeline_tag: 5 });

    expect(repo).not.toHaveProperty('sha');
    expect(repo).not.toHaveProperty('pipelineTag');
  });
});

describe('repoFromDetail', () => {
  it('names the repo as the caller asked, whatever case the answer used', () => {
    expect(repoFromDetail('alice/ink', { id: 'Alice/Ink', sha: 'f'.repeat(40) })).toMatchObject({
      id: 'alice/ink',
      sha: 'f'.repeat(40),
    });
  });

  it('refuses an answer that is not an object', () => {
    expect(repoFromDetail('alice/ink', [])).toBeUndefined();
    expect(repoFromDetail('alice/ink', null)).toBeUndefined();
  });
});

describe('HubRepoRawSchema', () => {
  it('accepts what repoFromListItem makes, and refuses a repo with a wrong field', () => {
    const repo = repoFromListItem({
      id: 'alice/ink',
      siblings: [{ rfilename: 'a.safetensors', lfs: { sha256: HASH, size: 5 } }],
    });

    expect(HubRepoRawSchema.safeParse(repo).success).toBe(true);
    expect(HubRepoRawSchema.safeParse({ ...repo, likes: 'many' }).success).toBe(false);
    expect(HubRepoRawSchema.safeParse({ ...repo, id: '../x' }).success).toBe(false);
  });
});

describe('the LLM fields of a repo', () => {
  it('keeps gguf and the first base model that is a repo id, and nothing for odd values', () => {
    const repo = repoFromDetail('unsloth/m-GGUF', {
      gguf: { architecture: 'qwen35', context_length: 8192, total: 4_000_000_000 },
      cardData: { base_model: ['not a repo id', 'Qwen/Qwen3.5-4B'] },
    });
    expect(repo).toMatchObject({
      gguf: { architecture: 'qwen35', contextLength: 8192, totalParams: 4_000_000_000 },
    });
    // only the first entry is tried: 'not a repo id' is no id, so there is no base model
    expect(repo).not.toHaveProperty('baseModel');

    const plain = repoFromDetail('unsloth/m-GGUF', {
      gguf: { architecture: '', context_length: -3, total: 'many' },
      cardData: { base_model: 5 },
    });
    expect(plain).not.toHaveProperty('gguf');
    expect(plain).not.toHaveProperty('baseModel');
  });

  it('is read back by the cache schema', () => {
    const repo = repoFromDetail('unsloth/m-GGUF', {
      gguf: { architecture: 'gemma4' },
      cardData: { base_model: 'google/gemma-4-e4b' },
    });
    expect(LlmRepoRawSchema.parse(repo)).toEqual(repo);
  });
});
