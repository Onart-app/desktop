import { common } from '../../common.ts';
import { environment } from '../entities/environment.ts';
import { settings } from '../entities/settings.ts';
import { workspace } from '../entities/workspace.ts';
import { frameActions } from '../features/frame-actions.ts';

/** The Ukrainian words of `web/widgets/c-settings-app`. */
export const cSettingsApp = {
  /** The device's own look, the two rows at the head of «Застосунок». */
  look: {
    language: {
      label: common.languageNoun,
      /** «Як у системі (Українська)»: the bracket names what the system gives now. */
      system: (given: string): string => `Як у системі (${given})`,
      uk: 'Українська',
      en: 'English',
    },
    theme: {
      label: 'Тема',
      system: (given: string): string => `Як у системі (${given})`,
      dark: 'Темна',
      light: 'Світла',
    },
    /** A pick that could not be kept. */
    notSaved: workspace.look.notSaved,
  },
  /** The data folder's row and its confirm. */
  dataFolder: {
    label: 'Тека даних',
    empty: workspace.look.noIcons,
    notFit: 'Тека не підходить',
    same: 'Це вже поточна тека даних',
    notWritable: 'Немає доступу на запис',
    inUse: 'Тека відкрита в іншій студії',
    /** `product` is the app's name. */
    databaseNewer: (product: string): string => `Тека з новішої версії ${product}`,
    unreadable: 'База теки не читається',
    foreign: settings.path.plain.occupied,
    // Refusal: an anonymous session is open; end it before the data folder is changed.
    anonymous: 'Спершу завершіть анонімний сеанс',
    busy: environment.busy,
    setAtStart: 'Тека задана під час запуску',
    notChanged: 'Не вдалося змінити теку',
    openEmpty: 'Відкрити порожню',
    open: frameActions.rows.open,
    /** «Відкрити (3 проєкти)»: `projects` is the counted noun. */
    openWith: (projects: string): string => `Відкрити (${projects})`,
    checking: 'Перевірка…',
    opening: 'Відкриття…',
    /** The toast once the studio serves the new folder. */
    changed: 'Теку даних змінено',
  },
  /** The first run's root row. */
  root: {
    title: (product: string): string => `Тека ${product}`,
    holdsFrames: 'У студії вже є кадри: тека змінюється в «Застосунок»',
  },
  autostart: {
    title: 'Запускати разом із Windows',
    description: (product: string): string => `${product} стартує, коли ви входите в систему`,
  },
  zoom: common.scale,
  /** A write the shell did not take. */
  notSaved: workspace.look.notSaved,
};
