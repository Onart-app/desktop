import type { shellPage as ukSibling } from '../../uk/shell/shell-page.ts';
import type { Words } from '../../words.ts';

/** The English words of `shell/shell-page`. */
export const shellPage = {
  buttons: {
    retry: 'Try again',
    log: 'Open the log',
    quit: 'Quit',
    restartBackend: 'Restart the backend',
    retryStop: 'Try once more',
    quitAnyway: 'Quit anyway',
    defaultFolder: 'Default folder',
    previousVersion: 'Go back to the previous version',
    closeOther: 'Close it and open this one',
  },
  logTail: 'End of the backend log',
} satisfies Words<typeof ukSibling>;
