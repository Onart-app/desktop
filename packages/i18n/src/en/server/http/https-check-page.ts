import type { httpsCheckPage as ukSibling } from '../../../uk/server/http/https-check-page.ts';
import type { Words } from '../../../words.ts';

/** The English words of `server/http/https-check-page`. */
export const httpsCheckPage = {
  title: 'https check',
  rootFingerprint:
    "The studio's root, SHA-256 fingerprint (compare it with what the studio shows):",
  downloadRoot: 'Download the root',
  warnedQuestion: 'Did the browser warn about the certificate before it opened this page?',
  warned: 'Yes, it warned',
  clean: 'No, no warning',
  again: 'Measure again',
  waiting: '…',
  measuring: 'measuring…',
  recorded: 'recorded',
  needPassword: 'a password is needed: open /app/ first and enter it',
  failed: 'error',
  silent: 'the studio did not answer',
} satisfies Words<typeof ukSibling>;
