import { common } from '../common.ts';
import { shellPage } from './shell-page.ts';

/** The Ukrainian words of `shell/tray`: the rows of the tray menu, and its memory info row. */
export const tray = {
  openStudio: 'Відкрити студію',
  openBrowser: 'Відкрити в браузері',
  openMemory: 'Відкрити памʼять',
  loadAll: 'Усе в памʼять',
  loadAllNoRoom: 'Усе в памʼять | немає місця',
  unloadAll: common.allFromMemory,
  unloadAllInUse: 'Усе з памʼяті | іде генерація',
  unloadAllChanging: 'Усе з памʼяті | іде зміна памʼяті',
  restartBackend: shellPage.buttons.restartBackend,
  stopBackend: 'Зупинити бекенд',
  autostart: 'Автозапуск',
  quit: shellPage.buttons.quit,
  /** The row that writes the support report into Downloads, the studio up or not, and the question in the window when it fails. */
  supportReport: 'Звіт для підтримки',
  reportRetry: common.retry,
  reportClose: common.close,
  reportFailed: {
    room: 'Не вдалося: забракло місця на диску',
    read: 'Не вдалося: файл журналу не прочитався',
    write: 'Не вдалося: файл звіту не записався',
    slow: 'Не вдалося: звіт не зібрався за дві хвилини',
  },
  // Info-row name of a loaded part that belongs to the other side (the image model for the assistant's side, and the reverse).
  otherSideModel: 'модель іншого боку',
  /** A part the engine holds with no file and no class to name it by. */
  unnamedPart: common.modelNoun,
  place: {
    vram: 'у VRAM',
    ram: 'у RAM',
    split: 'VRAM і RAM',
  },
  held: (name: string, place: string): string => `${name} ${place}`,
  loadingPart: (name: string): string => `${name} завантажується`,
  infoNone: 'Памʼять: не завантажено',
  infoLoading: 'Памʼять: завантажується',
  info: (parts: readonly string[]): string => `Памʼять: ${parts.join(', ')}`,
};
