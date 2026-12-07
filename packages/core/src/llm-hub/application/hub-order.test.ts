import { describe, expect, it } from 'vitest';

import { llmFields } from '../domain/facets.ts';
import { arrangeRepos } from './hub-order.ts';

import type { Filters, LlmHubRepo, LlmHubSort } from '@onart/contracts';

const repo = (id: string, own: Partial<LlmHubRepo> = {}): LlmHubRepo => {
  const [author = 'a', name = id] = id.split('/');
  return {
    repo: id,
    author,
    name,
    provider: 'huggingface',
    likes: 0,
    downloads: 0,
    trusted: true,
    fit: 'full',
    installed: false,
    ...own,
  };
};

const A = repo('unsloth/a', { curated: { order: 1 }, downloads: 10 });
const B = repo('unsloth/b', { curated: { order: 0 }, downloads: 5 });
const C = repo('bartowski/c', { downloads: 900, likes: 3, createdAt: '2026-10-10T10:00:00.000Z' });
const D = repo('x/d', { downloads: 50, likes: 400, fit: 'none' });
const E = repo('x/e', { downloads: 20, fit: 'unknown', createdAt: '2026-10-18T10:00:00.000Z' });
const ALL = [A, B, C, D, E];

const ids = (
  items: readonly LlmHubRepo[],
  sort: LlmHubSort = 'recommended',
  filters: Filters = { memory: 'all' },
  narrow = '',
): string[] =>
  arrangeRepos(
    items,
    { sort, filters, narrow },
    llmFields(() => undefined),
  ).map((one) => one.repo);

describe('arrangeRepos', () => {
  it.each([
    ['recommended', ['unsloth/b', 'unsloth/a', 'bartowski/c', 'x/d', 'x/e']],
    ['popular', ['bartowski/c', 'x/d', 'x/e', 'unsloth/a', 'unsloth/b']],
    ['liked', ['x/d', 'bartowski/c', 'unsloth/a', 'unsloth/b', 'x/e']],
    ['new', ['x/e', 'bartowski/c', 'unsloth/a', 'unsloth/b', 'x/d']],
  ] as const)('orders by %s, the biggest first, ties by repo id', (sort, expected) => {
    expect(ids(ALL, sort)).toEqual(expected);
  });

  it('breaks a tie by repo id, not by arrival', () => {
    expect(ids([repo('b/z', { likes: 1 }), repo('a/y', { likes: 1 })], 'liked')).toEqual([
      'a/y',
      'b/z',
    ]);
  });

  it('reads a missing or broken creation time as the oldest', () => {
    const odd = repo('a/odd', { createdAt: 'not a date' });
    expect(ids([odd, C], 'new')).toEqual(['bartowski/c', 'a/odd']);
  });

  it('hides what fits nowhere under the default «Підтримуються» but keeps what is not judged yet', () => {
    expect(ids(ALL, 'recommended', {})).not.toContain('x/d');
    expect(ids(ALL, 'recommended', {})).toContain('x/e');
    expect(ids(ALL, 'recommended', { memory: 'all' })).toContain('x/d');
  });

  it('keeps the repos with a chosen author, a projector and a long enough context', () => {
    const rows = [
      repo('x/vis', { vision: true, contextMax: 40_000 }),
      repo('y/plain', { vision: false, contextMax: 4096 }),
      repo('y/blank'),
    ];
    expect(ids(rows, 'popular', { vision: 'yes' })).toEqual(['x/vis']);
    expect(ids(rows, 'popular', { author: ['y'] })).toEqual(['y/blank', 'y/plain']);
    expect(ids(rows, 'popular', { context: '32k' })).toEqual(['x/vis']);
    expect(ids(rows, 'popular', { context: '8k' })).toEqual(['x/vis']);
    expect(ids(rows, 'popular', { context: 'any' })).toHaveLength(3);
  });

  it('narrows by the name, the author and the repo id, ignoring case, spaces and punctuation', () => {
    const rows = [repo('unsloth/gemma-4-E4B-it-GGUF', { name: 'gemma-4-E4B-it-GGUF' }), B];
    expect(ids(rows, 'recommended', {}, 'GEMMA 4')).toEqual(['unsloth/gemma-4-E4B-it-GGUF']);
    expect(ids(rows, 'recommended', {}, 'unsloth')).toHaveLength(2);
    expect(ids(rows, 'recommended', {}, 'zzz')).toEqual([]);
    expect(ids(rows, 'recommended', {}, ' - ')).toHaveLength(2);
  });

  it('does not change its input', () => {
    const before = [...ALL];
    arrangeRepos(
      ALL,
      { sort: 'popular', filters: {}, narrow: 'x' },
      llmFields(() => undefined),
    );
    expect(ALL).toEqual(before);
  });
});
