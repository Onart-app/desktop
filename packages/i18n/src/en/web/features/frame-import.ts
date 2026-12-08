import { plural } from '../shared/lib/plural.ts';

import type { frameImport as ukSibling } from '../../../uk/web/features/frame-import.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/features/frame-import`. */
export const frameImport = {
  frameAdded: 'Frame added',
  framesAdded: (n: number): string => `Added ${String(n)} ${plural.frame(n)}`,
  alreadyInCollection: 'Already in the collection',
} satisfies Words<typeof ukSibling>;
