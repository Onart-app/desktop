import { count } from '../../../plural.ts';

import type { lora as ukSibling } from '../../../uk/web/entities/lora.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/entities/lora`. */
export const lora = {
  refusals: {
    unsupported: 'Not compatible with the model',
    notFound: 'LoRA not found',
    noDetail: 'No such LoRA',
  },
  fields: {
    compat: 'Compatibility',
    base: 'Base model',
    triggers: 'Trigger words',
    origin: 'Origin',
    compatible: 'Compatible',
    has: 'Has',
    own: 'Own',
  },
  fileState: {
    incompatible: 'Not compatible with this model',
    unknown: 'File not recognized',
    incompatibleWord: 'incompatible',
    uncheckedWord: 'unchecked',
  },
  hub: {
    updated: 'Updated',
    files: (n: number, shown: string): string =>
      `${shown} ${count('en', n >= 1000 ? 5 : n, { one: 'file', other: 'files' })}`,
    updatedOn: (day: string): string => `updated ${day}`,
  },
  row: {
    base: (name: string): string => `Base model: ${name}`,
    forEditing: 'For editing',
    files: (count: string): string => `Files: ${count}`,
    unreadable: 'Header not read: compatibility not checked',
  },
  noCivitai: 'No LoRA on Civitai for this model',
  wordsSource: {
    user: 'own',
    card: 'from the card',
    file: 'from the file',
    readme: 'from the description',
    examples: 'from the examples',
  },
} satisfies Words<typeof ukSibling>;
