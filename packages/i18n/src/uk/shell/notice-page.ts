/**
 * The Ukrainian words of `shell/notice-page`: the pages that say why the studio did not start or could not be stopped. The
 * arguments that come from outside reach a leaf already escaped (the leaves hold HTML).
 */
export const noticePage = {
  unknownProgram: 'невідома програма',
  portBusy: (port: number): string => `Порт ${String(port)} зайнятий`,
  portHeldBy: (product: string, holder: string): string =>
    `Його тримає не ${product}, а ${holder}.`,
  closeThatProgram: 'Закрийте цю програму і спробуйте знову.',
  portAnswers: (port: number, product: string, status: number | undefined): string =>
    `За адресою 127.0.0.1:${String(port)} відповідає програма, яка не є ${product}${
      status === undefined ? '' : ` (HTTP ${String(status)})`
    }.`,
  closeIt: 'Закрийте її і спробуйте знову.',
  databaseNewerHeading: 'База даних новіша за застосунок',
  databaseNewer: (product: string): string =>
    `Її записала новіша версія ${product}, і ця збірка не знає частини змін у ній.`,
  databaseAdvice: 'Встановіть актуальну версію застосунку. Базу не змінюйте і не видаляйте.',
  migrationFailedHeading: 'Оновлення не вдалося завершити',
  migrationFailed: (product: string): string =>
    `Нова версія ${product} не змогла перенести дані. Базу й налаштування повернуто такими, якими вони були перед оновленням.`,
  migrationFailedWayBack: 'Можна повернутися на попередню версію або спробувати запустити знову.',
  migrationFailedNoWayBack:
    'Спробуйте запустити знову. Попередньої версії не збережено: за потреби встановіть її вручну.',
  timeoutHeading: (seconds: number): string => `Бекенд не відповів за ${String(seconds)} с`,
  timeoutStopped: 'Бекенд запустився, але не став готовим вчасно, і його зупинено.',
  timeoutLeftRunning:
    'Запуск тривав довше за відведений час. Бекенд міг ще запуститися: спробуйте знову за хвилину.',
  busyHeading: 'Бекенд ще запускається',
  busyBody: (product: string): string =>
    `Інший запуск ${product} триває, або бекенд уже працює, але не відповідає. Нічого не зупинено.`,
  busyAdvice: 'Зачекайте хвилину і спробуйте знову. Якщо не допомогло, перезапустіть бекенд.',
  // The page that offers to close the other copy of the app (stable and dev take turns on one port); `name` is that copy's name.
  otherCopyHeading: (name: string): string => `Зараз працює ${name}`,
  otherCopyAsk: 'Закрити її і відкрити цю?',
  otherCopyBusy: (name: string, holds: string): string =>
    `${name} зараз зайнята${holds === '' ? '' : `: ${holds}`}. Вона не закривається, доки не закінчить. Дочекайтесь кінця або закрийте її самі.`,
  otherCopyAnonymous: (name: string): string =>
    `У ${name} відкрита анонімна сесія з кадрами: закриття її видалить. Завершіть сесію там або збережіть кадри.`,
  otherCopyUnanswered: (name: string): string =>
    `${name} не відповіла на прохання закритися. Закрийте її самі.`,
  // What the other copy is busy with.
  otherCopyHolds: {
    job: 'кадри в роботі',
    queue: 'кадри в черзі',
    helper: 'виклик асистента',
    download: 'завантаження файлів',
    engine: 'встановлення рушія',
    session: 'анонімна сесія з кадрами',
  },
  buildMismatchHeading: 'Працює бекенд іншої збірки',
  buildMismatch: (server: string, shell: string): string =>
    `Бекенд: <b>${server}</b>. Це вікно: <b>${shell}</b>.`,
  buildMismatchAdvice: 'Перезапуск зупинить цей бекенд і запустить його знову з цієї збірки.',
  // Label of a backend build that predates build numbering.
  legacyBuild: 'до 6.1b',
  failedHeading: (product: string): string => `${product} не запустився`,
  stopFailedHeading: 'Бекенд не зупинився',
  stopFailed: 'Зупинка не завершилась вчасно, тож бекенд, імовірно, ще працює.',
  leftoverNames: {
    studio: 'бекенд',
    engine: 'ComfyUI',
    assistant: 'локальний асистент',
    'agent-server': 'сервер для агентів',
  },
  leftoverHeading: 'Не все зупинилося',
  leftoverRunning: (names: readonly string[]): string =>
    `Ще працює: ${names.map((name) => `<b>${name}</b>`).join(', ')}.`,
  leftoverIfLeft:
    'Якщо вийти зараз, це залишиться працювати і триматиме памʼять, доки його не зупинити.',
  startFailed: (product: string): string => `${product} не вдалося запустити.`,
};
