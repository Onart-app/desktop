import type { cSettingsKeys as ukSibling } from '../../../uk/web/widgets/c-settings-keys.ts';
import type { Words } from '../../../words.ts';

/** The English words of `web/widgets/c-settings-keys`. */
export const cSettingsKeys = {
  title: 'Single-letter keys',
  description: 'A single letter or digit pressed without Ctrl or Alt runs an action',
  turnedOn: 'Single-letter keys turned on',
  turnedOff: 'Single-letter keys turned off',
} satisfies Words<typeof ukSibling>;
