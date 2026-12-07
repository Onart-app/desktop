import { common } from '../../../common.ts';

import type { catalogQuery as ukSibling } from '../../../../uk/web/shared/lib/catalog-query.ts';
import type { Words } from '../../../../words.ts';

/** The English words of `web/shared/lib/catalog-query`. */
export const catalogQuery = {
  memory: { vram: 'VRAM only', 'vram-ram': 'VRAM and RAM', all: common.all } as Readonly<
    Record<string, string>
  >,
  adult: { hide: 'No 18+', show: 'With 18+', only: '18+ only' } as Readonly<Record<string, string>>,
  licenses: {
    yes: 'Commercial',
    no: 'Non-commercial',
    restricted: 'Restricted',
    outputs: 'Outputs may be sold',
    unknown: 'Not checked',
  } as Readonly<Record<string, string>>,
  sizes: {
    '<2.5B': '< 2.5B',
    '<5B': '< 5B',
    '<10B': '< 10B',
    '<16B': '< 16B',
    '<40B': '< 40B',
    '40B+': '≥ 40B',
  } as Readonly<Record<string, string>>,
  localProvider: 'My files',
  providerLabel: 'Source',
} satisfies Words<typeof ukSibling>;
