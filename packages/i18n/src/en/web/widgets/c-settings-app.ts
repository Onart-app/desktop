import { common } from '../../common.ts';
import { workspace } from '../entities/workspace.ts';

import { cSettingsApp as ukSibling } from '../../../uk/web/widgets/c-settings-app.ts';

import type { Words } from '../../../words.ts';

/** The English words of `web/widgets/c-settings-app`. */
export const cSettingsApp = {
  look: {
    language: {
      label: common.languageNoun,
      system: (given: string): string => `System default (${given})`,
      // a language is named by its own name in every language of the interface
      uk: ukSibling.look.language.uk,
      en: ukSibling.look.language.en,
    },
    theme: {
      label: 'Theme',
      system: (given: string): string => `System default (${given})`,
      dark: 'Dark',
      light: 'Light',
    },
    notSaved: workspace.look.notSaved,
  },
  root: {
    title: (product: string): string => `${product} folder`,
  },
  autostart: {
    title: 'Start with Windows',
    description: (product: string): string => `${product} starts when you sign in`,
  },
  zoom: 'Zoom',
  notSaved: workspace.look.notSaved,
} satisfies Words<typeof ukSibling>;
