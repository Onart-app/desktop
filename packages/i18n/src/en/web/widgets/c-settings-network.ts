import type { cSettingsNetwork as ukSibling } from '../../../uk/web/widgets/c-settings-network.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/widgets/c-settings-network`. */
export const cSettingsNetwork = {
  facts: {
    everyoneSees: 'Anyone who opens the studio sees and creates frames',
    noRemoteControl: 'The PC cannot be controlled from a phone',
    noInstall: 'The browser will not install the app over http',
    firewall:
      'Windows will ask once about the firewall: the studio port and UDP 5353 for the studio’s network name',
  },
  root: {
    title: 'Studio certificate',
    description:
      'Install it on the phone: the security warning goes away and the app can be installed',
    fingerprint: 'SHA-256 fingerprint',
    download: 'Download certificate',
    howTo: 'How to install',
  },
  addressOthers: 'Address for other devices',
  addressPc: 'Address on the PC',
  addressThis: 'This address',
  port: 'Port',
  portNow: (port: number): string => `now ${String(port)}`,
  password: {
    show: 'Show password',
    hide: 'Hide password',
    setFirst: 'Set a password first',
    notSaved: 'Not saved: try again',
    empty: 'Enter a password',
    min: (min: number): string => `At least ${String(min)} characters`,
    max: (max: number): string => `No more than ${String(max)} characters`,
  },
} satisfies Words<typeof ukSibling>;
