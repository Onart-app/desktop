import type { Doc } from '@onart/contracts';

/** A description of plain paragraphs, the document the fake studio answers with. */
export const docOf = (...paragraphs: string[]): Doc =>
  paragraphs.map((text) => ({ t: 'p', children: [{ t: 'text', text }] }));
