import { common } from '../common.ts';

/** The Ukrainian words of `shell/crash-page`: the pages for a backend that stopped or hangs and a window that stopped. */
export const crashPage = {
  stopped: 'Бекенд зупинився',
  // Line under the heading when the backend's log names no cause of the stop.
  noReason: 'У журналі бекенда немає причини.',
  hangHeading: common.backendSilent,
  hangAlive: 'Він працює, але вже довго не відповідає. Нічого не зупинено.',
  hangRestart:
    'Перезапуск зупинить його і запустить знову; робота, що не збереглась, може пропасти.',
  rendererGoneHeading: 'Вікно студії зупинилось',
  rendererGone: 'Бекенд працює, але сторінка студії зупинилась двічі поспіль.',
};
