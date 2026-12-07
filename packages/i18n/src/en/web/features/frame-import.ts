import { plural } from '../shared/lib/plural.ts';

import type { frameImport as ukSibling } from '../../../uk/web/features/frame-import.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/features/frame-import`. */
export const frameImport = {
  frameAdded: 'Frame added',
  framesAdded: (n: number): string => `Added ${String(n)} ${plural.frame(n)}`,
  framesAddedRefused: (n: number, refused: number): string =>
    `Added ${String(n)} ${plural.frame(n)}, ${String(refused)} rejected`,
  alreadyInCollection: 'Already in the collection',
  alreadyInCollectionRefused: (refused: number): string =>
    `Already in the collection, ${String(refused)} rejected`,
} satisfies Words<typeof ukSibling>;
