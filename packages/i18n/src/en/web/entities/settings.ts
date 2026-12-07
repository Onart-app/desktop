import { memory } from './memory.ts';

import type { settings as ukSibling } from '../../../uk/web/entities/settings.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/entities/settings`. */
export const settings = {
  lan: {
    description: 'Reachable from any network',
    toggled: (access: string, on: boolean): string => `${access} ${on ? 'on' : 'off'}`,
  },
  password: {
    title: 'Sign-in',
    field: 'Password',
    description: 'Sign-in on other devices; https is encrypted',
    on: 'Password on',
  },
  path: {
    inside: {
      models: 'Inside the models folder',
      engine: 'Inside the engine folder',
      gallery: 'Inside the gallery folder',
      'desktop-models': 'Inside the Comfy Desktop folder',
      service: 'Inside the service folder',
      data: 'Inside the studio data folder',
      program: 'Inside the program folder',
    },
    holds: {
      models: 'Contains the models folder',
      engine: 'Contains the engine folder',
      gallery: 'Contains the gallery folder',
      'desktop-models': 'Contains the Comfy Desktop folder',
      service: 'Contains the service folder',
      data: 'Contains the studio data folder',
      program: 'Contains the program folder',
    },
    plain: {
      'not-local': 'Only a disk of this PC',
      'drive-root': 'The root of a disk',
      occupied: 'The folder already holds other files',
      'not-a-folder': 'This is a file, not a folder',
    },
    systemDrive: (letter: string): string => `Drive ${letter}: is the system drive`,
    noDrive: (letter: string): string => `There is no drive ${letter}:`,
    incomplete: 'Incomplete path',
  },
  rights: {
    title: 'What other devices may do',
    all: 'Everything except network and folders',
    none: 'View only',
    pcOnly: {
      title: 'Always on this PC only',
      description: 'Network and password, these rights, folders and paths, quitting the studio',
    },
    generate: {
      title: 'Generate and edit frames',
      description: 'New frames, upscaling, ratings, trash',
    },
    models: { title: memory.failure.models, description: 'Download, stop and delete models' },
    engine: { title: memory.engine.title, description: 'Start and stop the engine' },
    settings: {
      title: 'Settings',
      description: 'Change the studio settings and update the engine',
    },
    destroy: {
      title: 'Delete permanently',
      description: 'Collections, workspaces and emptying the trash',
    },
    toggled: (title: string, on: boolean): string => `${title}: ${on ? 'on' : 'off'}`,
  },
  rootSteps: {
    title: 'How to install the certificate',
    ios: {
      title: 'iPhone and iPad, Safari',
      steps: [
        'In Safari download the certificate and press “Allow”.',
        'Settings, “Profile Downloaded”, Install: within 8 minutes.',
        'Settings, General, About, “Certificate Trust Settings”: turn on full trust for the studio certificate.',
      ],
      varies: 'The names of the items may differ a little by iOS version.',
    },
    android: {
      title: 'Android, Chrome',
      steps: [
        'Download the certificate.',
        'Settings: search for “CA certificate”, or open Security & privacy, More security settings, “Encryption & credentials”, Install a certificate, “CA certificate”.',
        'Confirm the warning and choose the downloaded file onart-root.crt.',
      ],
      varies: 'The names of the items may differ a little by maker.',
    },
    windows: {
      title: 'Windows, Chrome or Edge',
      steps: [
        'Download the certificate.',
        'Open the file onart-root.crt and press “Install Certificate”: it needs administrator rights.',
        'Choose “Local Machine” and the “Trusted Root Certification Authorities” store.',
      ],
      varies: 'The names of the items may differ a little by Windows version.',
    },
    macos: {
      title: 'macOS, Safari or Chrome',
      steps: [
        'Download the certificate.',
        'Open the file onart-root.crt: Keychain Access offers to add it to the “login” keychain.',
        'Double-click the certificate, expand “Trust” and set “When using this certificate” to “Always Trust”.',
      ],
      varies: 'The names of the items may differ a little by macOS version.',
    },
    foot: 'Then open this address again: it opens with no warning, and Chrome may offer “Install app”.',
  },
  copied: {
    address: 'Address copied',
    fingerprint: 'Fingerprint copied',
  },
} satisfies Words<typeof ukSibling>;
