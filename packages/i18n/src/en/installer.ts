import type { installer as ukSibling } from '../uk/installer.ts';
import type { Words } from '../words.ts';

import { common } from './common.ts';
import { tray } from './shell/tray.ts';

/** The decimal separator of the sizes, on the folder page and on the uninstaller's. */
const sizeDecimal = '.';

/** The English words of `installer`. */
export const installer = {
  requirements: {
    title: 'Requirements',
    text: 'Onart runs on any PC with Windows 10 or 11. Local images need an NVIDIA graphics card with driver 580 or newer; AMD graphics cards (Radeon RX 6000 and newer, Windows 11 only) and Intel Arc are not yet verified. Without a graphics card, models on other servers work. The ComfyUI engine is downloaded separately, ≈ 4GB, only when you choose it.',
  },
  folders: {
    title: 'Where to install Onart',
    subtitle: 'Models and engines are large: you can put them on another drive.',
    onart: 'Onart folder: the app, settings and your projects',
    heavy: 'Models and engines',
    needs: 'Needs',
    heavyFirst: 'The first ones take about 25GB',
    freeOn: '· free on',
    decimal: sizeDecimal,
    later: "You can change the folder for models and engines later in Onart's settings.",
    refusals: {
      path: 'Enter the full path of a folder on a drive of this PC',
      long: 'The path to this folder is too long for Windows: choose a shorter one',
      top: 'Choose a folder, not a whole drive',
      drive: 'This drive is not on this PC: choose a folder on an existing drive',
      system: 'This is a Windows system folder: choose another one',
      inside: "This folder lies in Onart's app, settings or projects: choose another one",
      room: 'This drive does not have enough free space: choose another drive or free some space',
      full: 'This folder already holds other files: choose an empty or a new one',
    },
  },
  uninstall: {
    title: 'What to remove',
    subtitle: 'Ticked items are deleted for good. Unticked ones stay.',
    rows: {
      program: 'The Onart app',
      gallery: 'Your pictures and projects',
      data: 'Settings, logs and cache',
      engines: 'Engines',
      models: 'Models',
    },
    kept: 'Needed by another copy of Onart ·',
    onlyCreated: "· only Onart's files; yours stay",
    frees: 'Frees',
    decimal: sizeDecimal,
    lessThanMb: 'under 1MB',
    moreThan: 'over',
    counting: 'Counting sizes…',
    progressTitle: 'Uninstalling Onart',
    progressSubtitle: 'Models are large, so this can take a few minutes.',
    caption: 'Onart Uninstall',
    stopping: 'Closing Onart…',
    notStopped: `Onart could not be closed, so nothing was removed.\n\nClose it: the Onart icon by the clock → ${tray.quit}. Then try again.`,
    removing: 'Removing the ticked items…',
    removalTimedOut: 'Removing what you ticked took too long; going on with the app files.',
    runValueKept: 'Could not remove the autostart entry:',
    pathTimedOut: 'Taking the onart command off the PATH took too long; the uninstall goes on.',
    unlisted: 'The rest could not be listed and stays where it is.',
    finishTitle: 'Onart is uninstalled',
    done: common.done,
    freed: 'Freed',
    left: 'Kept:',
    sharedWhy: '— needed by another copy of Onart',
    leftOthers: 'files Onart did not create are left',
    leftFailed: 'not everything could be removed, delete the rest by hand',
  },
} satisfies Words<typeof ukSibling>;
