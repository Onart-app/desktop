import type { DocBlock, DocInline } from '@onart/contracts';

/** About how many characters one chunk of a card's description holds: a block is never cut, so a chunk may run past it. */
const CHUNK_CHARS = 2000;

/** How many characters a line holds. */
const lineSize = (line: readonly DocInline[]): number =>
  line.reduce(
    (sum, piece) =>
      sum +
      (piece.t === 'text' || piece.t === 'code'
        ? piece.text.length
        : piece.t === 'strong' || piece.t === 'em' || piece.t === 'link'
          ? lineSize(piece.children)
          : 1),
    0,
  );

/** How many characters a block holds (a picture or a rule counts as one). */
function blockSize(block: DocBlock): number {
  switch (block.t) {
    case 'heading':
    case 'p':
      return lineSize(block.children);
    case 'list':
      return block.items.reduce(
        (sum, item) => sum + item.reduce((all, b) => all + blockSize(b), 0),
        0,
      );
    case 'table':
      return block.rows.reduce(
        (sum, row) => sum + row.reduce((all, cell) => all + lineSize(cell.children), 0),
        0,
      );
    case 'code':
      return block.text.length;
    case 'quote':
      return block.children.reduce((sum, b) => sum + blockSize(b), 0);
    case 'image':
    case 'rule':
      return 1;
  }
}

/**
 * Cuts a description's blocks into chunks of about `size` characters, at block boundaries, so a long card is drawn a chunk at a time as the
 * page scrolls. Joining the chunks gives the blocks back unchanged.
 */
export function readmeChunks(
  blocks: readonly DocBlock[],
  size: number = CHUNK_CHARS,
): DocBlock[][] {
  const chunks: DocBlock[][] = [];
  let current: DocBlock[] = [];
  let weight = 0;
  for (const block of blocks) {
    const own = blockSize(block);
    if (current.length > 0 && weight + own >= size) {
      chunks.push(current);
      current = [];
      weight = 0;
    }
    current.push(block);
    weight += own;
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}
