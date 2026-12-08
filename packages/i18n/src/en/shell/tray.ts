import { common } from '../common.ts';
import { shellPage } from './shell-page.ts';

import type { tray as ukSibling } from '../../uk/shell/tray.ts';
import type { Words } from '../../words.ts';

/** The English words of `shell/tray`. */
export const tray = {
  openStudio: 'Open the studio',
  openBrowser: 'Open in the browser',
  openMemory: 'Open memory',
  loadAll: 'Load all into memory',
  loadAllNoRoom: 'Load all into memory | no room',
  unloadAll: 'Unload all from memory',
  unloadAllInUse: 'Unload all from memory | generating',
  unloadAllChanging: 'Unload all from memory | memory is changing',
  restartBackend: shellPage.buttons.restartBackend,
  stopBackend: 'Stop the backend',
  autostart: 'Autostart',
  quit: shellPage.buttons.quit,
  supportReport: 'Support report',
  reportRetry: common.retry,
  reportClose: common.close,
  reportFailed: {
    room: 'Failed: the disk ran out of room',
    read: 'Failed: a log file could not be read',
    write: 'Failed: the report file could not be written',
    slow: 'Failed: the report was not gathered in two minutes',
  },
  otherSideModel: 'a model of the other side',
  unnamedPart: common.modelNoun,
  place: {
    vram: 'in VRAM',
    ram: 'in RAM',
    split: 'VRAM and RAM',
  },
  held: (name: string, place: string): string => `${name} ${place}`,
  loadingPart: (name: string): string => `${name} loading`,
  infoNone: 'Memory: nothing loaded',
  infoLoading: 'Memory: loading',
  info: (parts: readonly string[]): string => `Memory: ${parts.join(', ')}`,
} satisfies Words<typeof ukSibling>;
