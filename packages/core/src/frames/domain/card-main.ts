import type { Author, Frame } from '@onart/contracts';

/**
 * Whether `author`'s work may pass a card's main to a version of its own: the user always may; an agent only on a
 * card with no row of the user's, trashed or purged ones included, because an agent's work never changes the picture the user sees on his
 * own card, it waits in the history. So a card stays his after he presses an agent's waiting version: the main's author then is the agent's.
 */
export const takesMain = (author: Author, rows: readonly Pick<Frame, 'author'>[]): boolean =>
  author === 'user' || rows.every((row) => row.author !== 'user');
