import { common } from '../../../common.ts';

import type { license as ukSibling } from '../../../../uk/web/shared/lib/license.ts';
import type { Words } from '../../../../words.ts';

/** The English words of `web/shared/lib/license`. */
export const license = {
  meaning: {
    yes: 'Allows commercial use',
    no: 'Non-commercial use only',
    restricted: 'Commercial use with conditions',
    outputs: 'Pictures may be sold, the weights may not',
    unknown: 'Terms not checked',
  },
  unread: 'unread',
  codeNames: {
    'civitai-sell': 'Civitai: the model may be sold',
    'civitai-use': 'Civitai: images may be sold',
    'civitai-none': 'Civitai: non-commercial only',
    other: 'other licence',
  } as Readonly<Record<string, string>>,
  hint: (fact: string): string => `${common.license}: ${fact}`,
} satisfies Words<typeof ukSibling>;
