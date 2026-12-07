import { common } from '../common.ts';

/** The Ukrainian words of `shell/shell-page`: the footer buttons of every page the shell shows, and the log's intro line. */
export const shellPage = {
  buttons: {
    retry: common.retry,
    log: 'Відкрити журнал',
    quit: 'Вийти',
    restartBackend: 'Перезапустити бекенд',
    // Button on the page that follows a stop which did not finish: ask the stop again.
    retryStop: 'Спробувати ще',
    quitAnyway: 'Вийти все одно',
    // Button on the data-folder page: start with the default data folder.
    defaultFolder: 'Типова тека',
    // Button on the page of an update whose first start failed: run the installer of the version that was kept.
    previousVersion: 'Повернути попередню версію',
    // Button on the page that says the other copy of the app is running: close it and start this one.
    closeOther: 'Закрити і відкрити цю',
  },
  logTail: 'Кінець журналу бекенда',
};
