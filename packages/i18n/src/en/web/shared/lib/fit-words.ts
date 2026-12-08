import { installer } from '../../../installer.ts';

import type { fitWords as ukSibling } from '../../../../uk/web/shared/lib/fit-words.ts';
import type { Words } from '../../../../words.ts';

/** What a model's fit says, in English. */
export const fitWords = {
  hint: {
    full: 'Fits in VRAM',
    partial: 'Fits in VRAM and RAM',
    none: 'Does not fit',
  },
  short: {
    full: 'Fast',
    partial: 'Slow',
    none: 'Too heavy',
  },
  needLabel: installer.folders.needs,
  free: (size: string): string => `${size} free`,
  lacks: (size: string): string => `${size} short`,
  lacksNote: 'even with half the RAM',
  takes: {
    full: (size: string): string => `Takes ${size} of VRAM`,
    partial: (size: string): string => `Takes ${size} of VRAM and RAM`,
    none: (size: string): string => `Takes ${size}`,
  },
} satisfies Words<typeof ukSibling>;
