import { common } from '../../common.ts';
import { environment } from '../entities/environment.ts';
import { workspace } from '../entities/workspace.ts';
import { frameActions } from '../features/frame-actions.ts';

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
  dataFolder: {
    label: 'Data folder',
    empty: workspace.look.noIcons,
    notFit: 'This folder cannot be used',
    same: 'This is already the data folder',
    notWritable: 'No write access',
    inUse: 'The folder is open in another studio',
    databaseNewer: (product: string): string => `The folder is from a newer ${product}`,
    unreadable: 'The folder’s database cannot be read',
    foreign: 'The folder already holds other files',
    anonymous: 'End the anonymous session first',
    busy: environment.busy,
    setAtStart: 'The folder is set at launch',
    notChanged: 'Could not change the folder',
    openEmpty: 'Open empty',
    open: frameActions.rows.open,
    openWith: (projects: string): string => `Open (${projects})`,
    checking: 'Checking…',
    opening: 'Opening…',
    changed: 'Data folder changed',
  },
  root: {
    title: (product: string): string => `${product} folder`,
    holdsFrames: 'The studio already holds frames: change the folder in “App”',
  },
  autostart: {
    title: 'Start with Windows',
    description: (product: string): string => `${product} starts when you sign in`,
  },
  zoom: 'Zoom',
  notSaved: workspace.look.notSaved,
} satisfies Words<typeof ukSibling>;
