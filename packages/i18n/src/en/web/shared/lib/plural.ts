import { count } from '../../../../plural.ts';

import type { plural as ukSibling } from '../../../../uk/web/shared/lib/plural.ts';
import type { Words } from '../../../../words.ts';

/** «Frame» for a number: the word alone (`2` → «frames»). */
const frame = (n: number): string => count('en', n, { one: 'frame', other: 'frames' });

const model = (n: number): string => count('en', n, { one: 'model', other: 'models' });

const file = (n: number): string => count('en', n, { one: 'file', other: 'files' });

/** The counted nouns in English: two forms, and the Ukrainian cases repeat the plain word. */
export const plural = {
  frame,
  frameGenitive: frame,
  framesWord: (n: number): string => (n === 1 ? 'Frame' : `${String(n)} ${frame(n)}`),
  version: (n: number): string => count('en', n, { one: 'version', other: 'versions' }),
  newVersion: (n: number): string => count('en', n, { one: 'new version', other: 'new versions' }),
  collection: (n: number): string => count('en', n, { one: 'collection', other: 'collections' }),
  collectionAccusative: (n: number): string =>
    count('en', n, { one: 'collection', other: 'collections' }),
  collectionGenitive: (n: number): string =>
    count('en', n, { one: 'collection', other: 'collections' }),
  reference: (n: number): string => count('en', n, { one: 'reference', other: 'references' }),
  savedText: (n: number): string => count('en', n, { one: 'saved text', other: 'saved texts' }),
  selection: (n: number): string => count('en', n, { one: 'selection', other: 'selections' }),
  boardNote: (n: number): string => count('en', n, { one: 'board note', other: 'board notes' }),
  image: (n: number): string => count('en', n, { one: 'image', other: 'images' }),
  step: (n: number): string => count('en', n, { one: 'step', other: 'steps' }),
  model,
  file,
  modelCount: (n: number): string => `${String(n)} ${model(n)}`,
  fileCount: (n: number): string => `${String(n)} ${file(n)}`,
} satisfies Words<typeof ukSibling>;
