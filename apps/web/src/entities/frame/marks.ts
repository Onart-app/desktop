import { isMainFrame } from '@onart/contracts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { Frame, FrameId } from '@onart/contracts';

/** The card's main among `items`: the active row that is main (a card with none alive has none to show). */
export function mainOf(items: readonly Frame[]): Frame | undefined {
  return items.find((item) => item.status === 'active' && isMainFrame(item));
}

/**
 * The row that holds the user's marks (vote, «Обране», comment) for `id`, read from the studio now: the frame itself when it is its card's
 * main, else the card's main (marks live on a card's main, as `useCardVersions`' `marked` says for the open frame). A flip of
 * the history swaps against this value, never against what the page drew when the act was made.
 */
export async function markedFrame(client: StudioClient, id: FrameId): Promise<Frame> {
  const frame = await client.frames.get({ id });
  if (isMainFrame(frame)) {
    return frame;
  }
  const card = await client.frames.versions({ id });
  return mainOf(card.items) ?? frame;
}
