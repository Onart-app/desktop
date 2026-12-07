import { describe, expect, it } from 'vitest';

import { isGenerateItem, isImportItem } from './feed.ts';

import type { NoteSummary, TurnListEntry, TurnListItem } from '@onart/contracts';

const note = (id: string): NoteSummary =>
  ({
    id,
    author: 'agent:claude',
    createdAt: '2026-10-17T10:00:00.000Z',
    message: id,
    frames: [],
  }) as unknown as NoteSummary;

const generate = (notes: NoteSummary[]): TurnListItem =>
  ({ turn: { id: 'trn_g' }, frames: [], jobs: [], notes }) as unknown as TurnListItem;

const upload = (): TurnListEntry =>
  ({
    kind: 'import',
    upload: { id: 'trn_up', kind: 'import', author: 'user', createdAt: 'x', count: 1 },
    frames: [],
  }) as unknown as TurnListEntry;

const feed: TurnListEntry[] = [
  { kind: 'note', note: note('trn_alone') },
  generate([note('trn_one'), note('trn_two')]),
  generate([]),
];

describe('the turns.list feed', () => {
  it('tells a generation turn from a standalone note', () => {
    expect(feed.map(isGenerateItem)).toEqual([false, true, true]);
  });
});

describe('an upload in the feed', () => {
  it('is neither a generation turn nor a note, and has its own test', () => {
    const entries: TurnListEntry[] = [...feed, upload()];
    expect(entries.map(isGenerateItem)).toEqual([false, true, true, false]);
    expect(entries.map(isImportItem)).toEqual([false, false, false, true]);
  });
});
