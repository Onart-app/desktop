import type { LayoutOptions, LayoutSection, RowBlock } from './layout.ts';

/** A 1000 px gallery with a 200 px slider, 10 px gaps and 30 px between sections. */
export const OPTIONS: LayoutOptions = { width: 1000, rowHeight: 200, gap: 10, sectionGap: 30 };

/** `n` entries named `k0…`, each with `aspect`; the item is the entry's own index. */
export const entries = (n: number, aspect: number, from = 0) =>
  Array.from({ length: n }, (_, i) => ({ key: `k${String(from + i)}`, aspect, item: from + i }));

/** A section of these entries, under a head of this height when given. */
export const section = (
  key: string,
  items: ReturnType<typeof entries>,
  head?: number,
): LayoutSection<number, string> => ({
  key,
  ...(head === undefined ? {} : { head: { height: head, item: `head-${key}` } }),
  entries: items,
});

/** The rows among a flow's blocks. */
export const rowsOf = (blocks: readonly { kind: string }[]): RowBlock<number>[] =>
  blocks.filter((block): block is RowBlock<number> => block.kind === 'row');
