import { common } from '../../common.ts';
import { count } from '../../../plural.ts';
import { noticePage } from '../../shell/notice-page.ts';
import { app } from '../app.ts';
import { pSettings } from '../pages/p-settings.ts';
import { cUpdateModal } from './c-update-modal.ts';

/** The Ukrainian words of `web/widgets/c-settings-update`: the Onart block of «Застосунок». */
export const cSettingsUpdate = {
  /** The running version named in a sentence (the update notice). */
  version: (version: string) => `Версія ${version}`,
  /** The block's state line when nothing newer stands. */
  latest: 'Встановлено останню версію',
  /** The state line's tooltip: the time of the last good check, today. */
  checkedAt: (time: string) => `Перевірено о ${time}`,
  /** The same, when the check was on another day; `when` is the day and the clock. */
  checkedOn: (when: string) => `Перевірено ${when}`,
  unchecked: 'ще не перевірено',
  checking: 'перевіряю…',
  /** The block's state line while a newer version stands. */
  available: (next: string) => `Доступна версія ${next}`,
  offline: (at: string | null) =>
    at === null ? 'не вдалося перевірити' : `не вдалося перевірити, остання перевірка ${at}`,
  /** The button of the block that opens the section of thanks and licences. */
  credits: pSettings.sections.credits,
  /** The repository, or its release, is not there. */
  notFound: 'оновлення не знайдено',
  /** The button that asks the repository now. */
  check: common.check,
  /** The button that installs the newer version; Ukrainian says it with the reload offer's word. */
  update: app.reload,
  /** The button that ends the update before the studio is stopped. */
  cancel: common.cancel,
  /** Why «Перевірити» and «Оновити» are refused while an update runs (their tooltip). */
  installing: 'Оновлення вже виконується',
  /** The heading over the newer version's notes. */
  notes: (next: string) => `Що нового у ${next}`,
  /** The row's description while the update is under way; `next` is the version it installs. */
  act: {
    /** Nothing holds the studio any more, the update is about to start. */
    preparing: (next: string) => `Починаю оновлення до ${next}`,
    /** The update waits for the studio's work to end; `holds` names what it waits for (the words of `holds`). */
    waiting: (next: string, holds: string) =>
      `Оновлення до ${next} чекає, доки закінчиться: ${holds}`,
    downloading: (next: string, percent: number) => `Завантажую ${next}: ${String(percent)}%`,
    verifying: (next: string) => `Перевіряю інсталятор ${next}`,
    /** The installer of the version that runs now is fetched from its own release and kept, so the way back stands. */
    keeping: (running: string, percent: number) =>
      `Зберігаю версію ${running}, щоб можна було повернутися: ${String(percent)}%`,
    copying: cUpdateModal.act.copying,
    /** The app window closes and the installer runs; the new version starts by itself. */
    stopping: (next: string) => `Встановлюю ${next}: застосунок закриється й відкриється сам`,
    /** The new version builds the engine it pins; `index` of `total` is the step (0 before the first). */
    engine: cUpdateModal.act.engine,
    /** The update stopped before the studio was stopped; `why` is one of the words of `failures`. */
    failed: (why: string) => `Не вдалося оновити: ${why}. Нічого не змінено`,
    /** This process started on the new version after an update. */
    updated: (to: string) => `Оновлено до ${to}`,
  },
  /** What the update waits for. */
  holds: {
    /** The frames that run or wait, counted. */
    frames: (n: number) =>
      `${String(n)} ${count('uk', n, { one: 'кадр', few: 'кадри', many: 'кадрів' })} у черзі`,
    helper: noticePage.otherCopyHolds.helper,
    download: noticePage.otherCopyHolds.download,
    engine: noticePage.otherCopyHolds.engine,
    session: noticePage.otherCopyHolds.session,
  },
  /** Why an update failed before the studio was stopped. */
  failures: {
    'download-failed': 'інсталятор не вдалося завантажити',
    'hash-differs': 'інсталятор не збігається з контрольною сумою випуску',
    'hash-missing': 'випуск не дає контрольної суми для свого інсталятора',
    'no-room': 'на диску немає місця',
    'copy-failed': 'копії бази й налаштувань не вдалося зберегти',
    'no-shell': 'немає вікна застосунку, яке закрило б студію і запустило інсталятор',
  },
};
