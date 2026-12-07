import { describe, expect, it } from 'vitest';

import { readmeChunks } from './readme-chunks.ts';

import type { DocBlock } from '@onart/contracts';

const paragraph = (text: string): DocBlock => ({ t: 'p', children: [{ t: 'text', text }] });

describe('readmeChunks', () => {
  it('cuts at block boundaries only, and the chunks joined give the blocks back', () => {
    const blocks = Array.from({ length: 30 }, (_, at) =>
      paragraph(`Paragraph ${String(at)} ${'word '.repeat(20)}`),
    );
    const chunks = readmeChunks(blocks, 500);

    expect(chunks.length).toBeGreaterThan(3);
    expect(chunks.flat()).toEqual(blocks);
  });

  it('weighs a table by its cells, keeps a block longer than a chunk whole and gives no chunk for no blocks', () => {
    const table: DocBlock = {
      t: 'table',
      rows: [[{ children: [{ t: 'text', text: 'x'.repeat(600) }] }]],
    };
    expect(readmeChunks([paragraph('a'), table, paragraph('b')], 500)).toEqual([
      [paragraph('a')],
      [table],
      [paragraph('b')],
    ]);
    expect(readmeChunks([paragraph('x'.repeat(5000))], 500)).toHaveLength(1);
    expect(readmeChunks([])).toEqual([]);
  });
});
