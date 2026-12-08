import { count } from '../../../plural.ts';
import { common } from '../../common.ts';
import { tray } from '../../shell/tray.ts';

import { conflictLines } from '../shared/lib/conflict-lines.ts';
import { hubWords } from '../shared/lib/hub-words.ts';
import { cParamsPanel } from '../widgets/c-params-panel.ts';
import { cSettingsDisk } from '../widgets/c-settings-disk.ts';
import { cTopBar } from '../widgets/c-top-bar.ts';
import { environment } from '../entities/environment.ts';
import { memory } from '../entities/memory.ts';
import { storage } from '../entities/storage.ts';
import { workspace } from '../entities/workspace.ts';
import { pSettings } from '../pages/p-settings.ts';

/** The one word of the button of the file's writing, and of the progress line of it. */
const exportWord = 'Експорт';
/** The one word of the button of the file's reading, and of the progress line of it. */
const importWord = 'Імпорт';

/** The Ukrainian words of `web/features/transfer`: the four acts of the row after the main block of «Дисковий простір» that move the settings and a gallery to another PC. */
export const transfer = {
  /** The name of the row of the two cells (read by a screen reader; the cells' own titles stand on screen). */
  title: 'Перенести на інший ПК',
  settings: {
    title: common.settings,
    /** What the settings file holds. */
    sub: 'Усі налаштування й бібліотеки, з промтами',
  },
  gallery: {
    title: workspace.look.icons.images,
    /** The gallery's count of workspaces beside its title. */
    workspaces: (n: number): string =>
      `${String(n)} ${count('uk', n, { one: 'робочий простір', few: 'робочі простори', many: 'робочих просторів' })}`,
    frames: cSettingsDisk.frames,
  },
  /** A button and the head of its ask: the file is written. */
  exportAct: exportWord,
  /** A button and the head of its ask: the file is read. */
  importAct: importWord,
  exportSettings: 'Експорт налаштувань',
  importSettings: 'Імпорт налаштувань',
  exportGallery: 'Експорт галереї',
  importGallery: 'Імпорт галереї',
  stop: common.stop,
  /** The ask's first step of an import in a browser: «Далі» reads the file the path names. */
  next: pSettings.firstRun.next,
  ask: {
    settingsHint: 'Налаштування, промти, профілі, стилі й тригерні слова',
    galleryHint: 'Кадри, робочі простори, колекції, оцінки й коментарі',
    secrets: 'З ключами доступу',
    secretsHint: 'Ключі джерел, хмарних моделей і сервера асистента',
    /** The label of the field where a browser tab types the folder of the file. */
    folder: 'Тека для файлу',
    /** What an empty folder field means. */
    folderDefault: workspace.look.icons.download,
    /** The label of the field where a browser tab types the path of the file to read. */
    file: 'Файл .zip',
    filePlaceholder: 'D:\\Move\\Onart-settings.zip',
    allWorkspaces: 'Усі робочі простори',
    /** The foot of a gallery export: how many workspaces of how many are ticked. */
    chosen: (n: number, of: number): string => `${String(n)} з ${String(of)}`,
    /** The head's second fact of an import: the PC the file was made on. */
    fromPc: (pc: string): string => `з ПК ${pc}`,
    /** The mark on a workspace that has a namesake here. */
    taken: 'є тут',
    takenHint: 'Додасться поруч, під новою назвою',
    needs: (drive: string, size: string): string => `На ${drive} потрібно ${size}`,
    free: (size: string): string => `вільно ${size}`,
    short: (drive: string): string => `На ${drive} не вистачає місця`,
    /** The settings import's first row: what the file replaces. */
    replaces: common.settings,
    replacesHint: 'замінять поточні, крім тек, мережі й ключів цього ПК',
    replacesNothing: 'уже такі самі',
    /** A library row's count: the items in the file, and how many of them this studio lacks and gets. */
    libraryCount: (inFile: number, added: number): string =>
      added === 0
        ? `${String(inFile)}: усі вже є`
        : `${String(inFile)}, додасться ${String(added)}`,
  },
  /** The settings sections as a person knows them, by the key the studio stores them under. */
  sections: {
    memory: 'Памʼять моделей',
    history: cTopBar.history.title,
    keys: cTopBar.keysWindow,
    remote: 'Права інших пристроїв',
    update: 'Оновлення',
    cloud: common.sectionCloudModels,
    previews: 'Превʼю',
    storage: workspace.look.icons['trash-2'],
    helpers: 'Помічники',
    engine: common.sectionEngine,
    prompts: pSettings.sections.prompts,
    llm: common.assistant,
    devices: 'Місце частин моделей',
    models: 'Вибір моделей',
    sourceKeys: hubWords.sourceKeysTitle,
  },
  /** The saved libraries a settings file carries, by their table. */
  libraries: {
    presets: 'Збережені промти й стилі',
    profiles: cParamsPanel.profile.menu,
    lora_trigger_words: 'Тригерні слова',
  },
  progress: {
    export: exportWord,
    import: importWord,
    /** The bytes done of the total beside the bar. */
    bytes: (done: string, total: string): string => `${done} з ${total}`,
  },
  done: {
    exported: (size: string, file: string): string => `Збережено ${size}: ${file}`,
    /** The tail of the line of an export that left frames out for a file they lost. */
    skipped: (n: number): string =>
      `${String(n)} ${count('uk', n, { one: 'кадр', few: 'кадри', many: 'кадрів' })} без файлів пропущено`,
    imported: (frames: number, spaces: number): string =>
      `Додано ${String(frames)} ${count('uk', frames, { one: 'кадр', few: 'кадри', many: 'кадрів' })} у ${String(spaces)} ${count('uk', spaces, { one: 'робочий простір', few: 'робочі простори', many: 'робочих просторів' })}`,
    settingsImported: 'Налаштування імпортовано',
  },
  /** Why an export or import did not end well, by the studio's cause. */
  failed: {
    cancelled: cTopBar.downloads.stopped,
    room: tray.reportFailed.room,
    format: 'Не вдалося: файл не з Onart або пошкоджений',
    copy: 'Не вдалося: файли не скопіювались',
  },
  /** The row of the support report in «Застосунок»: its title and fact, the ask before the file is written and the phone's line. */
  report: {
    title: tray.supportReport,
    sub: 'Один файл із журналами, щоб знайти збій',
    askTitle: 'Експорт звіту',
    askHint: 'Без ключів і картинок, шляхи тек лишаються',
    /** The bar's step while the file is being gathered. */
    gathering: 'Збираю звіт…',
    logs: storage.places.logs,
    /** The logs by the part of Onart that writes each. */
    parts: {
      studio: 'Студія',
      shell: 'Вікно',
      launcher: 'Запуск',
      engine: memory.engine.title,
      assistant: common.assistant,
      installer: environment.installingBare,
    },
    /** A log longer than the bound: the newest part stays, `kept` of `whole`. */
    cut: (kept: string, whole: string): string => `останні ${kept} з ${whole}`,
    versions: 'Версії',
    versionsHint: 'Onart, рушій, Python, драйвер',
    hardware: 'Залізо',
    jobs: 'Останні завдання й помилки',
    jobsHint: (n: number, days: number): string =>
      `${String(n)} за ${String(days)} ${count('uk', days, { one: 'день', few: 'дні', many: 'днів' })}`,
    /** The phone's line: the browser holds the file. */
    downloaded: (size: string, file: string): string => `Завантажено ${size}: ${file}`,
    /** Why a report was not written when the disk had room: a file it gathers could not be read, or its own file could not be written. */
    failed: {
      read: tray.reportFailed.read,
      write: tray.reportFailed.write,
    },
  },
  /** What a refused start is told by, by the reason the studio gave. */
  refused: {
    running: 'Уже триває інший експорт або імпорт',
    moving: conflictLines.moving,
    'low-disk': 'Не вистачає місця на диску',
    format: 'Файл не з Onart або пошкоджений',
  },
};
