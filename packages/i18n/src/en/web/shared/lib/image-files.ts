import { count } from '../../../../plural.ts';

import type { imageFiles as ukSibling } from '../../../../uk/web/shared/lib/image-files.ts';
import type { Words } from '../../../../words.ts';

/** The English words of `web/shared/lib/image-files`. */
export const imageFiles = {
  miss: {
    format: 'Format not supported',
    'too-large': 'File too large',
    unreadable: 'File is damaged',
  },
  missNamed: (name: string, reason: string): string => `${name}: ${reason}`,
  rejected: (n: number): string =>
    `${String(n)} ${count('en', n, { one: 'file', other: 'files' })} rejected`,
} satisfies Words<typeof ukSibling>;
