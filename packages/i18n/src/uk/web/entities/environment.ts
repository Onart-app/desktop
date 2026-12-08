import { common } from '../../common.ts';
import { noticePage } from '../../shell/notice-page.ts';
import { frame } from './frame.ts';
import { workspace } from './workspace.ts';

/** The Ukrainian words of `web/entities/environment`. */
export const environment = {
  /** The step headings of the engine install (`product` is the app's name). */
  steps: {
    preflight: 'Перевірка',
    resources: (product: string): string => `Файли ${product}`,
    checkout: noticePage.leftoverNames.engine,
    python: 'Python',
    venv: 'Середовище Python',
    lock: 'Список пакетів',
    packages: 'Пакети',
    modelPaths: 'Теки моделей',
    torch: 'Перевірка GPU',
    nodeList: 'Можливості рушія',
    record: 'Завершення',
    /** The heading of a step this app does not know (a newer studio added one). */
    unknown: 'Крок',
  },
  /** The headings of llama.cpp's update steps. */
  llamaSteps: {
    download: workspace.look.icons.download,
    unpack: 'Розпакування',
    switch: 'Перемикання',
  },
  /** The step count: «7 з 11». */
  position: (index: string, total: string): string => `${index} з ${total}`,
  /** The title of an install that failed. */
  installFailed: 'Встановлення не вдалося',
  /** uv's summary phases as facts. */
  uvPhases: {
    resolved: 'Знайдено',
    removed: 'Прибрано',
    audited: 'Перевірено',
  },
  /** The line above a button while jobs wait. */
  busy: 'Черга не порожня',
  /** The value of the packages cell when they are behind the lock. */
  outdated: 'застаріли',
  /** What an update moves, by part. */
  parts: {
    packages: 'пакети',
    pack: 'вузли GGUF',
  },
  /** The state lines of the engine's card while it installs or updates, and the retry button. */
  installing: 'Встановлення рушія',
  updating: 'Оновлення рушія',
  updateFailed: 'Оновлення не вдалося',
  retry: 'Повторити',
  /** The progress line under a running engine's row: the tooltip's step count, the words of the steps that have none of their own, and a named file. */
  run: {
    stepOf: (position: string): string => `Крок ${position}`,
    packages: 'Встановлення пакетів',
    setup: common.settings,
    file: (word: string, name: string, size: string): string => `${word}: ${name}, ${size}`,
  },
  /** What each engine does, the second line of its row while no flags stand there. */
  engineAbout: {
    comfy: 'Генерує зображення',
    llama: 'Запускає асистента',
  },
  /** An engine's word in its row when its download or update was pressed while the other engine installs: it starts after it. */
  waiting: 'чекає',
  /** The first run's switch while no engine is installed: its title, its line, the state line of an engine that is not offered, and the history row of a flip. */
  localTitle: 'Локальна генерація',
  localNote: 'Рушій ComfyUI на цьому ПК',
  localOff: 'Локальну генерацію вимкнено',
  localToggled: (on: boolean): string => `Локальна генерація: ${on ? 'увімкнено' : 'вимкнено'}`,
  /** The note above the update button. */
  framesDiffer: 'Нові кадри можуть трохи відрізнятися',
  /** The toast that an install or update ended (`version` as `v0.44.2`; `what` the moved parts). */
  engineInstalled: (version: string): string => `Рушій встановлено: ComfyUI ${version}`,
  engineUpdated: (what: string): string => `Рушій оновлено: ${what}`,
  /** Why an install did not finish, by kind (`other` has none). */
  failure: {
    network: 'Завантаження обірвалось',
    diskFull: 'Закінчилось місце на диску',
    blocked: 'Тека рушія не записується',
    runtimeMissing: 'Бракує Microsoft Visual C++',
    // The chosen engine folder already holds files that Onart did not create.
    foreignFolder: 'У теці рушія є чужі файли',
    engineLoad: 'Рушій встановлено, але він не запускається',
    supply: 'Не вдалося отримати файли рушія',
  },
  /** What the person does about it, by way. */
  ways: {
    freeSpace: 'Звільніть місце на диску й повторіть',
    // Suggested fix action of a failed install; the plain «choose folder» button sits beside it.
    otherFolder: 'Оберіть іншу теку',
    installTool: 'Встановіть потрібний інструмент і повторіть',
    installRuntime: 'Встановіть Microsoft Visual C++ Redistributable і повторіть',
    reinstallApp: (product: string): string => `Перевстановіть ${product}`,
  },
  /** What the hardware banner says about this PC. */
  hardware: {
    /** The banner's title for a PC that runs the models well. */
    titleGood: 'Цей ПК генерує локально',
    /** The banner's title for a PC that fits only the small models. */
    titleSmall: 'Цей ПК генерує малими моделями',
    /** The banner's title for a PC that runs no model. */
    titleNone: 'Цей ПК не генерує локально',
    /** The video card's fact (`name` as the driver reports it). */
    device: (name: string): string => `Відеокарта: ${name}`,
    /** The video card's memory fact (`size` as `8GB`). */
    vram: (size: string): string => `${size} VRAM`,
    noDevice: 'Відеокарту не знайдено',
    /** The line under the banner's download button: what the engine is and what it takes to download. */
    engineCost: 'Рушій: ComfyUI, ≈ 4GB',
    onProcessor: 'на процесорі',
    unverified: (vendor: string, product: string): string =>
      `Відеокарти ${vendor} ще не перевірені з ${product}`,
    oldDriver: 'Драйвер NVIDIA застарів: оновіть його до версії 580 або новішої',
    needsWindows11: 'Для відеокарт AMD потрібна Windows 11',
  },
  /** Why an install or sync did not start, as short facts. */
  problems: {
    toolMissing: (tool: string): string => `Немає ${tool}`,
    toolOld: (tool: string, minimum: string): string => `Старий ${tool}, треба ${minimum}`,
    space: (drive: string, size: string): string => `На ${drive} бракує ${size}`,
    place: 'Тека рушія заборонена',
    /** The folder the engine was to be built in and why the studio's folder rules refuse it (`why` reads «Містить теку моделей»). */
    folder: (path: string, why: string): string => `Тека рушія ${path}: ${why}`,
    /** The same with the folder it lies in or holds after `why` («Містить теку моделей F:\Studio\models»). */
    folderAt: (path: string, why: string, at: string): string => `Тека рушія ${path}: ${why} ${at}`,
    /** The engine's folder is too long for the paths the install writes in it: the most characters the folder may have. */
    long: (path: string, max: number): string =>
      `Шлях до теки рушія ${path} задовгий для Windows: до ${String(max)} символів. Оберіть коротший.`,
    resources: (product: string): string => `Бракує файлів ${product}`,
    failed: frame.job.failed,
  },
  /** The readiness line of an engine being installed, bare and with its position. */
  installingBare: 'Встановлення',
  installingAt: (position: string): string => `Встановлення ${position}`,
};
