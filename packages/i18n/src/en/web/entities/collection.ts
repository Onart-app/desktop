import { workspace } from './workspace.ts';

import type { collection as ukSibling } from '../../../uk/web/entities/collection.ts';
import type { Words } from '../../../words.ts';

/** The words of `web/entities/collection`, in English. */
export const collection = {
  newName: 'New selection',
  gone: 'The selection is already gone',
  alreadyIn: (name: string): string => `Already in “${name}”`,
  put: (frames: string, name: string): string => `${frames} added to “${name}”`,
  taken: (frames: string, name: string): string => `${frames} removed from “${name}”`,
  notIn: (name: string): string => `Not in “${name}”`,
  putFailed: 'Not added to the selection',
  takeFailed: 'Not removed from the selection',
  removed: (name: string): string => `Selection “${name}” deleted`,
  removeFailed: 'Selection not deleted',
  createFailed: 'Selection not created',
  renamed: (name: string): string => `Selection renamed: “${name}”`,
  renameFailed: workspace.acts.renameFailed,
} satisfies Words<typeof ukSibling>;
