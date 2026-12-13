import type { cSettingsEnvironment as ukSibling } from '../../../uk/web/widgets/c-settings-environment.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/widgets/c-settings-environment`. */
export const cSettingsEnvironment = {
  flags: {
    label: 'Extra engine flags',
    changed: 'Extra engine flags changed',
    short: 'Flags',
    none: 'None',
    clear: 'Clear flags',
    notSaved: 'Not saved: try again',
    waitingComfy: 'Applies at the next engine start',
    waitingLlama: 'Applies after the current request',
    dropped: (flags: string): string => `The engine rejected: ${flags}`,
    refusal: {
      managed: (flag: string): string => `Managed by the studio: ${flag}`,
      studio: (flag: string): string => `Needed by the studio: ${flag}`,
      notAFlag: (flag: string): string => `Not a flag: ${flag}`,
      unknown: (flag: string): string => `The engine does not know ${flag}`,
      conflict: (flag: string, other: string): string =>
        `Cannot be used together: ${flag} and ${other}`,
      conflictAlone: (flag: string): string => `Cannot be used together: ${flag}`,
      badValue: (flag: string): string => `Wrong value: ${flag}`,
    },
  },
  installProgress: 'Install progress',
  installStopped: 'Install stopped',
  reportCopied: 'Report copied',
} satisfies Words<typeof ukSibling>;
