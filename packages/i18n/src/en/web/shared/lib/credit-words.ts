import type { creditWords as ukSibling } from '../../../../uk/web/shared/lib/credit-words.ts';
import type { Words } from '../../../../words.ts';

/** The English words of `web/shared/lib/credit-words`. */
export const creditWords = {
  'no-key': {
    row: 'no key',
    text: 'No server key: add it under “Cloud models” in the settings',
  },
  off: {
    row: 'server off',
    text: 'The server is switched off under “Cloud models” in the settings',
  },
  'price-unknown': {
    row: 'price unknown',
    text: 'The price of a frame could not be read, so the monthly limit cannot be checked',
  },
  'limit-reached': {
    row: 'over the limit',
    text: 'The request would pass the monthly spending limit',
  },
  balance: { row: 'no credit', text: 'The server account has no credit left' },
  auth: { row: 'key refused', text: 'The server did not accept the key' },
} satisfies Words<typeof ukSibling>;
