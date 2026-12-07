import { shellPage } from './shell-page.ts';

import type { busyWarning as ukSibling } from '../../uk/shell/busy-warning.ts';
import type { Words } from '../../words.ts';

/** The English words of `shell/busy-warning`. */
export const busyWarning = {
  things: {
    queue: 'a generation or frames in the queue',
    downloads: 'a model download',
    saves: 'a file being saved',
  },
  consequence: {
    quit: 'Quitting also stops the studio: the work will be interrupted.',
    stop: 'Stopping the backend will interrupt the work.',
    restart: 'Restarting the backend will interrupt the work.',
  },
  confirm: {
    quit: shellPage.buttons.quit,
    stop: 'Stop',
    restart: 'Restart',
  },
  cancel: 'Cancel',
  message: (things: readonly string[], consequence: string): string =>
    `Still in progress: ${things.join(', ')}. ${consequence}`,
} satisfies Words<typeof ukSibling>;
