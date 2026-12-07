import type { format as ukSibling } from '../../../../uk/web/shared/lib/format.ts';
import type { Words } from '../../../../words.ts';

/** The English words of `web/shared/lib/format`. */
export const format = {
  freeRoom: (size: string): string => `${size} free`,
} satisfies Words<typeof ukSibling>;
