import { common } from '../common.ts';
import { shellPage } from './shell-page.ts';

/** The Ukrainian words of `shell/busy-warning`: the question before a stop that would lose work. */
export const busyWarning = {
  // What would be lost, as noun phrases: joined by commas into the message line («Ще триває: …»).
  things: {
    queue: 'генерація або кадри в черзі',
    downloads: 'завантаження моделей',
    saves: 'збереження файлу',
  },
  consequence: {
    quit: 'Вихід зупинить і студію: робота перерветься.',
    stop: 'Зупинка бекенда перерве роботу.',
    restart: 'Перезапуск бекенда перерве роботу.',
  },
  confirm: {
    quit: shellPage.buttons.quit,
    stop: common.stop,
    restart: 'Перезапустити',
  },
  cancel: 'Скасувати',
  message: (things: readonly string[], consequence: string): string =>
    `Ще триває: ${things.join(', ')}. ${consequence}`,
};
