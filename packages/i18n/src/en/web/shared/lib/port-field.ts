import type { portField as ukSibling } from '../../../../uk/web/shared/lib/port-field.ts';
import type { Words } from '../../../../words.ts';

/** The English words of `web/shared/lib/port-field`. */
export const portField = {
  number: 'A whole number from 1 to 65535',
  figma: (from: number, to: number): string => `${String(from)}–${String(to)} are taken by Figma`,
  studio: 'The port was not accepted',
  busy: 'The port is in use',
} satisfies Words<typeof ukSibling>;
