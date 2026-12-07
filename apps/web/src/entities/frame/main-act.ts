import { recordAct, swapFlips } from '../../shared/lib/index.ts';
import { markedFrame } from './marks.ts';
import { VERSION_WORDS } from './version-words.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { FrameId } from '@onart/contracts';

/**
 * The row of a main that passed from `was` to `now`. A flip swaps: its undo reads the main that stands (on `now`'s card) and
 * makes `was` main, its redo makes main what the undo found; the viewer follows the main by itself (`frame.mainChanged`). `detail` says which
 * version it was.
 */
export function recordMainChange(
  client: StudioClient,
  was: FrameId,
  now: FrameId,
  detail: string | undefined,
): void {
  recordAct({
    label: VERSION_WORDS.madeMain,
    frames: [was, now],
    mark: 'version',
    detail,
    ...swapFlips<FrameId>(was, {
      read: async () => (await markedFrame(client, now)).id,
      write: async (id) => {
        await client.frames.setMain({ id });
      },
    }),
  });
}
