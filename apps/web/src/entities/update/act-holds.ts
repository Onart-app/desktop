import { w } from '../../shared/i18n/index.ts';

import type { UpdateWait } from '@onart/contracts';

/**
 * What the update waits for, in words, joined with commas. A running frame and the frames that wait are one hold, said as a count of frames
 * (never a frame's id); the count is at least one while the studio's status says one holds the update. The row in the settings and the
 * update window say it the same way.
 */
export const holdsOf = (holds: readonly UpdateWait[], frames: number): string => {
  const text = w().web.widgets.cSettingsUpdate.holds;
  const words: string[] = [];
  for (const hold of holds) {
    const word =
      hold.kind === 'job' || hold.kind === 'queue'
        ? text.frames(Math.max(1, frames))
        : text[hold.kind];
    if (!words.includes(word)) {
      words.push(word);
    }
  }
  return words.join(', ');
};
