import type { crashPage as ukSibling } from '../../uk/shell/crash-page.ts';
import type { Words } from '../../words.ts';

/** The English words of `shell/crash-page`. */
export const crashPage = {
  stopped: 'The backend stopped',
  noReason: 'The backend log gives no reason.',
  hangHeading: 'The backend does not answer',
  hangAlive: 'It is running but has not answered for a long time. Nothing has been stopped.',
  hangRestart: 'A restart stops it and starts it again; work that was not saved may be lost.',
  rendererGoneHeading: 'The studio window stopped',
  rendererGone: 'The backend is running, but the studio page stopped twice in a row.',
} satisfies Words<typeof ukSibling>;
