import { describe, expect, it } from 'vitest';

import { loraFields } from './facets.ts';
import { arrangeLoras } from './hub-order.ts';

import type { Filters, HubRepo, HubSort } from '@onart/contracts';

const repo = (name: string, over: Partial<HubRepo> = {}): HubRepo => ({
  repo: `acme/${name}`,
  author: 'acme',
  name,
  provider: 'huggingface',
  likes: 10,
  downloads: 100,
  kind: 'image',
  nsfw: false,
  fileCount: 1,
  installed: false,
  ...over,
});

const items = [
  repo('alpha', {
    likes: 5,
    downloads: 900,
    createdAt: '2026-01-01T00:00:00.000Z',
    lastModified: '2026-10-01T00:00:00.000Z',
  }),
  repo('beta', {
    likes: 50,
    downloads: 100,
    createdAt: '2026-09-01T00:00:00.000Z',
    lastModified: '2026-03-01T00:00:00.000Z',
  }),
  repo('gamma', { likes: 20, downloads: 400 }),
];

const names = (
  rows: readonly HubRepo[],
  sort: HubSort = 'popular',
  narrow = '',
  filters: Filters = {},
): string[] =>
  arrangeLoras(
    rows,
    { sort, filters, narrow },
    loraFields(() => undefined),
  ).map((one) => one.name);

describe('arrangeLoras', () => {
  it('sorts by downloads, likes, creation and last change, the biggest first', () => {
    expect(names(items, 'popular')).toEqual(['alpha', 'gamma', 'beta']);
    expect(names(items, 'liked')).toEqual(['beta', 'gamma', 'alpha']);
    // a repo with no date is the oldest
    expect(names(items, 'new')).toEqual(['beta', 'alpha', 'gamma']);
    expect(names(items, 'updated')).toEqual(['alpha', 'beta', 'gamma']);
  });

  it('leaves the repos marked 18+ out, adds them or lists them alone', () => {
    const marked = [...items, repo('delta', { nsfw: true, downloads: 9999 })];
    expect(names(marked, 'popular', '', { adult: 'show' })).toEqual([
      'delta',
      'alpha',
      'gamma',
      'beta',
    ]);
    expect(names(marked, 'popular', '', { adult: 'hide' })).toEqual(['alpha', 'gamma', 'beta']);
    expect(names(marked, 'popular', '', { adult: 'only' })).toEqual(['delta']);
    // no filter at all reads the default, «З 18+»
    expect(names(marked)).toHaveLength(4);
  });

  it('breaks ties by repo id and leaves the input alone', () => {
    const tied = [repo('b', { downloads: 1 }), repo('a', { downloads: 1 })];
    expect(names(tied)).toEqual(['a', 'b']);
    expect(tied.map((one) => one.name)).toEqual(['b', 'a']);
  });

  it('narrows by the name and the author, ignoring case, diacritics, spaces and punctuation', () => {
    // Ukrainian names, as data: the fold must keep ґ and г apart
    const ground = 'грунт';
    const author = 'ґаврило';
    const folded = 'гаврило';
    const named = [
      repo('Ink-Wash', { repo: 'zed/Ink-Wash', author: 'zed' }),
      repo(ground, { repo: `${author}/${ground}`, author }),
    ];
    expect(names(named, 'popular', 'ink wash')).toEqual(['Ink-Wash']);
    expect(names(named, 'popular', '  INKWASH ')).toEqual(['Ink-Wash']);
    expect(names(named, 'popular', 'zed')).toEqual(['Ink-Wash']);
    expect(names(named, 'popular', ground.toUpperCase())).toEqual([ground]);
    // ґ and г are different letters: they are not folded together
    expect(names(named, 'popular', folded)).toEqual([]);
    expect(names(named, 'popular', author)).toEqual([ground]);
    expect(names(named, 'popular', 'nothing')).toEqual([]);
    expect(names(named, 'popular', '')).toHaveLength(2);
  });
});
