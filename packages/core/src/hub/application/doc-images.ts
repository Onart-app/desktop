import { imagePath } from './thumb-index.ts';

import type { ThumbIndex } from './thumb-index.ts';
import type { Doc, DocBlock, DocInline } from '@onart/contracts';

/** An https address on a Hugging Face host: the only place the studio's picture proxy fetches from. */
const onHuggingFace = (src: string): boolean =>
  /^https:\/\/([^/]+\.)?(huggingface\.co|hf\.co)\//.test(src);

/** A picture of the document with the studio's path to it when the studio can serve it (it registers the address). */
function withThumb<P extends { src: string }>(picture: P, thumbs: ThumbIndex): P {
  return onHuggingFace(picture.src)
    ? { ...picture, thumb: imagePath(thumbs.register(picture.src)) }
    : picture;
}

/** One line of a document with its pictures given their paths. */
function lineWith(line: readonly DocInline[], thumbs: ThumbIndex): DocInline[] {
  return line.map((piece): DocInline => {
    if (piece.t === 'image') {
      return withThumb(piece, thumbs);
    }
    return piece.t === 'strong' || piece.t === 'em' || piece.t === 'link'
      ? { ...piece, children: lineWith(piece.children, thumbs) }
      : piece;
  });
}

/** One block with its pictures given their paths. */
function blockWith(block: DocBlock, thumbs: ThumbIndex): DocBlock {
  switch (block.t) {
    case 'image':
      return withThumb(block, thumbs);
    case 'heading':
    case 'p':
      return { ...block, children: lineWith(block.children, thumbs) };
    case 'list':
      return { ...block, items: block.items.map((item) => item.map((b) => blockWith(b, thumbs))) };
    case 'quote':
      return { ...block, children: block.children.map((b) => blockWith(b, thumbs)) };
    case 'table':
      return {
        ...block,
        rows: block.rows.map((row) =>
          row.map((cell) => ({ ...cell, children: lineWith(cell.children, thumbs) })),
        ),
      };
    case 'code':
    case 'rule':
      return block;
  }
}

/**
 * The document the page draws: the cached one with every picture the studio can fetch (those on Hugging Face) given its
 * `/hub/images/<key>` path, registered with the picture index now (the index is in memory, so a cached document is
 * registered again after a restart). A picture elsewhere keeps no path: the browser loads nothing but the studio's own.
 */
export function servedDoc(doc: Doc, thumbs: ThumbIndex): Doc {
  return doc.map((block) => blockWith(block, thumbs));
}
