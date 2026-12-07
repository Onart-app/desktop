import type { startPage as ukSibling } from '../../uk/shell/start-page.ts';
import type { Words } from '../../words.ts';

/** The English words of `shell/start-page`. */
export const startPage = {
  waitLine: 'The backend is starting…',
} satisfies Words<typeof ukSibling>;
