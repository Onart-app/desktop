import type { conflictLines as ukSibling } from '../../../../uk/web/shared/lib/conflict-lines.ts';
import type { Words } from '../../../../words.ts';

/** The English words of `web/shared/lib/conflict-lines`. */
export const conflictLines = {
  moving: 'The gallery is being moved',
  unreachable: 'The drive is not connected',
  unsettled: 'The move is not finished',
  unreadable: 'The drive cannot be read: check the connection',
  forgetOnly: 'Delete the records only',
  inUse: 'The frame is in use right now',
  busy: 'The collection is still generating',
  reachable: 'Delete the frame together with its files',
  anonymous: 'Profiles are not saved in a session',
  updating: 'An update is installing: new work can start once the new version is running',
} satisfies Words<typeof ukSibling>;
