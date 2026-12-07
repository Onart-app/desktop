import type { downloads as ukSibling } from '../../../uk/web/entities/downloads.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/entities/downloads`. */
export const downloads = {
  stopped: 'Download stopped',
  leftovers: 'Unfinished',
  resume: 'Resume',
  dismissFailed: 'Could not dismiss',
} satisfies Words<typeof ukSibling>;
