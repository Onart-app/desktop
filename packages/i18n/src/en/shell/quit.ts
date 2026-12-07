import { noticePage } from './notice-page.ts';

import type { quit as ukSibling } from '../../uk/shell/quit.ts';
import type { Words } from '../../words.ts';

/** The English words of `shell/quit`. */
export const quit = {
  stopping: 'Stopping…',
  left: noticePage.leftoverHeading,
} satisfies Words<typeof ukSibling>;
