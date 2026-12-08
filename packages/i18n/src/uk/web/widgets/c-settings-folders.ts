import { installer } from '../../installer.ts';
import { environment } from '../entities/environment.ts';
import { memory } from '../entities/memory.ts';
import { workspace } from '../entities/workspace.ts';

/** The Ukrainian words of `web/widgets/c-settings-folders`. */
export const cSettingsFolders = {
  /** The rows' labels. */
  label: {
    gallery: workspace.look.icons.images,
    models: memory.failure.models,
    engine: memory.engine.title,
    /** The row of the models and the engines together, where another row already holds the app's own folder. */
    ownRoot: installer.folders.heavy,
  },
  /** The ask once a new folder is chosen while the old one holds files: what stays there (`what` as `3,9GB` or «3 проєкти»), and the two answers. */
  inOld: (what: string): string => `У старій теці ${what}`,
  inOldBare: 'У старій теці є файли',
  /** The answer that uses the new folder empty and leaves the old files where they are. */
  startEmpty: 'Почати з порожньої',
  move: 'Перенести',
  /** The line above the answers while jobs wait. */
  queueBusy: environment.busy,
  retry: environment.retry,
  moveProgress: 'Хід перенесення',
  defaultKept: 'Типову теку не змінено',
  /** The toast after a path is copied (the models' rows share it). */
  pathCopied: 'Шлях скопійовано',
  /** The value of a folder that has none. */
  none: workspace.look.noIcons,
  /** The refusals of a move. */
  refusal: {
    lowDisk: 'Бракує місця',
    lowDiskSizes: (need: string, free: string): string =>
      `Бракує місця: треба ${need}, вільно ${free}`,
    running: 'Перенесення вже триває',
    /** The engine's folder is not this studio's own to move (a studio that runs another program's engine). */
    notOwned: 'Рушій не належить цій студії: його теку не можна перенести',
    /** The folder is used by another copy of Onart on this PC (`by` its folder): a move would take its files from under it. */
    shared: (by: string): string =>
      `Цю теку використовує інша копія Onart (${by}): її не можна перенести`,
  },
};
