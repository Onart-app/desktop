import { common } from '../../common.ts';
import { workspace } from '../entities/workspace.ts';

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
  /** The label of the Onart folder's row. */
  root: {
    title: (product: string): string => `Тека ${product}`,
  },
  autostart: {
    title: 'Запускати разом із Windows',
    description: (product: string): string => `${product} стартує, коли ви входите в систему`,
  },
  zoom: common.scale,
  /** A write the shell did not take. */
  notSaved: workspace.look.notSaved,
};
