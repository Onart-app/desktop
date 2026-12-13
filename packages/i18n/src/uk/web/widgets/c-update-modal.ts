/** The Ukrainian words of `web/widgets/c-update-modal`: the update window. The version and «Оновити» are the «Оновлення» row's. */
export const cUpdateModal = {
  title: 'Доступне оновлення',
  /** The button that closes the window and leaves the update for later (the row in the settings still offers it). */
  later: 'Пізніше',
  /** The release's day in the facts line under the title; `day` is the day and the month. */
  published: (day: string): string => `вийшла ${day}`,
  /** What the foot says while the update runs: one line for each step of the act, in the first person. The version stands once, in the head. */
  act: {
    /** Nothing holds the studio any more, the update is about to start. */
    preparing: 'Починаю оновлення',
    /** The update waits for the studio's work to end; `holds` names what it waits for. */
    waiting: (holds: string): string => `Чекаю, доки закінчиться: ${holds}`,
    downloading: 'Завантажую інсталятор',
    verifying: 'Перевіряю інсталятор',
    /** The installer of the version that runs now is fetched and kept, so the way back stands; `running` is that version. */
    keeping: (running: string): string => `Зберігаю ${running}, щоб можна було повернутися`,
    copying: 'Зберігаю копії бази й налаштувань',
    /** The app window closes and the installer runs; the new version starts by itself. */
    stopping: 'Встановлюю: застосунок закриється й відкриється сам',
    /** The new version builds the engine it pins, beside the one in use; `index` of `total` is the step (0 before the first). */
    engine: (index: number, total: number): string =>
      total === 0
        ? 'Оновлюю локальний рушій'
        : `Оновлюю локальний рушій: крок ${String(index)} з ${String(total)}`,
  },
};
