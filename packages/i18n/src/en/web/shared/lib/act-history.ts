import type { actHistory as ukSibling } from '../../../../uk/web/shared/lib/act-history.ts';
import type { Words } from '../../../../words.ts';

/** The English words of `web/shared/lib/act-history`. */
export const actHistory = {
  redo: 'Redo',
  dead: {
    gone: 'It is gone',
    expired: 'The time to undo has passed',
    settled: 'Already final',
    superseded: 'There is a newer change',
    notEmpty: 'It is no longer empty',
  },
} satisfies Words<typeof ukSibling>;
