import type { galleryMove as ukSibling } from '../../../uk/web/entities/gallery-move.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/entities/gallery-move`. */
export const galleryMove = {
  checking: 'Checking files',
  moving: 'Moving',
  changed: 'The gallery changed while copying',
  copyFailed: 'Could not copy',
  rebuilding: 'Building the engine in the new folder',
  clearing: 'Clearing the old folder',
  changedFolder: 'The folder changed while copying',
} satisfies Words<typeof ukSibling>;
