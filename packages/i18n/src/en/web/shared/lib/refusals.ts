import type { refusals as ukSibling } from '../../../../uk/web/shared/lib/refusals.ts';
import type { Words } from '../../../../words.ts';

/** The English words of `web/shared/lib/refusals`. */
export const refusals = {
  engineFlags: (flags: string): string => `the engine did not start with the flags ${flags}`,
} satisfies Words<typeof ukSibling>;
