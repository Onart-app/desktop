import type { lanWords as ukSibling } from '../../../../uk/web/shared/lib/lan-words.ts';
import type { Words } from '../../../../words.ts';

/** The facts beside the access switch and the port field, in English. */
export const lanWords = {
  newNetwork: (network: string): string => `New network “${network}”`,
  unreadNetwork: 'The network could not be identified',
  httpsBusy: (port: number): string => `Port ${String(port)} is in use`,
  httpsFailed: 'The certificate was not created',
  pinned: 'Set at launch',
} satisfies Words<typeof ukSibling>;
