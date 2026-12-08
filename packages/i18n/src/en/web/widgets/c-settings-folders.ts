import { installer } from '../../installer.ts';

import type { cSettingsFolders as ukSibling } from '../../../uk/web/widgets/c-settings-folders.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/widgets/c-settings-folders`. */
export const cSettingsFolders = {
  label: {
    gallery: 'Gallery',
    models: 'Models',
    engine: 'Engine',
    ownRoot: installer.folders.heavy,
  },
  inOld: (what: string): string => `In the old folder: ${what}`,
  inOldBare: 'The old folder holds files',
  startEmpty: 'Start empty',
  move: 'Move',
  queueBusy: 'The queue is not empty',
  retry: 'Retry',
  moveProgress: 'Move progress',
  defaultKept: 'The default folder stays the same',
  pathCopied: 'Path copied',
  none: 'None',
  refusal: {
    lowDisk: 'Not enough space',
    lowDiskSizes: (need: string, free: string): string =>
      `Not enough space: needs ${need}, ${free} free`,
    running: 'A move is already running',
    notOwned: 'This engine is not the studio’s own: its folder cannot be moved',
    shared: (by: string): string =>
      `Another copy of Onart uses this folder (${by}): it cannot be moved`,
  },
} satisfies Words<typeof ukSibling>;
