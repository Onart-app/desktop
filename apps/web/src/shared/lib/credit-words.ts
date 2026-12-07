import { w } from '../i18n/index.ts';

import type { CreditState } from '@onart/contracts';

/**
 * The words of a state of credit and limits (`CREDIT_STATES`): `row` is the short word of a queue row, `text` the sentence of a tooltip, a
 * toast and a settings note. The one table the generate button, the queue row, the toast and the settings read.
 */
export function creditWords(state: CreditState): { readonly row: string; readonly text: string } {
  return w().web.shared.lib.creditWords[state];
}
