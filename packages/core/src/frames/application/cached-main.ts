import { cardIdOf, isMainFrame } from '@onart/contracts';

import type { SetMainFrame } from './set-main.ts';
import type { Author, CardId, Frame } from '@onart/contracts';

/** What a submit needs to show a cached version again (`takeCachedMain`). */
export interface CachedMainDeps {
  /**
   * Passes a card's main to the cached version a user's call hit: the same edit, or the same procedure, asked twice
   * shows the same version again. Without it a cache hit changes no main.
   */
  setMain?: SetMainFrame | undefined;
}

/**
 * A cached answer to a call that adds a version to a card (`asVersion`, a post-processing run): when the user made the
 * call and the frame that answers it is a version of that very card but not its main, it becomes the main, so asking for the
 * 2048 twice shows the 2048 again. An agent's call, a hit in another card and a hit that is the main already change nothing.
 * Run under the actions' lock by `setMain`; absent `setMain` (a studio of one writer) does nothing.
 */
export const takeCachedMain = async (
  setMain: SetMainFrame | undefined,
  cached: Frame | undefined,
  call: { readonly cardId: CardId | undefined; readonly author: Author },
): Promise<void> => {
  if (
    setMain === undefined ||
    cached === undefined ||
    call.cardId === undefined ||
    call.author !== 'user' ||
    cardIdOf(cached) !== call.cardId ||
    isMainFrame(cached)
  ) {
    return;
  }
  await setMain({ id: cached.id, author: 'user' });
};
