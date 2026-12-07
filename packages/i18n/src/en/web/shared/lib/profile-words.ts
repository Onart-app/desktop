import type { profileWords as ukSibling } from '../../../../uk/web/shared/lib/profile-words.ts';
import type { Words } from '../../../../words.ts';

/** The names of the three built-in profiles, in English. */
export const profileWords = {
  sketch: 'Sketch',
  standard: 'Standard',
  detail: 'Detail',
} satisfies Words<typeof ukSibling>;
