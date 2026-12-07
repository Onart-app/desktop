import { common } from '../../../common.ts';
import { frameActions } from '../../features/frame-actions.ts';
import type { seedNames as ukSibling } from '../../../../uk/web/shared/lib/seed-names.ts';
import type { Words } from '../../../../words.ts';

/** The English words of `web/shared/lib/seed-names`. */
export const seedNames = {
  mainWorkspace: 'Main',
  defaultProject: frameActions.collectionLabel,
  anonymousWorkspace: common.sideNames.session,
  anonymousProject: 'Session',
  negatives: {
    general: 'General',
    people: 'People',
    objects: 'Objects',
    landscape: 'Landscape',
    graphics: 'Graphics',
    threeD: '3D',
    noText: 'No text',
  },
} satisfies Words<typeof ukSibling>;
