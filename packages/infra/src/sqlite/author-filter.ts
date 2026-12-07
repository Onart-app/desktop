import type { Where } from './where.ts';
import type { AuthorKind } from '@onart/contracts';

/**
 * Keeps only the user's rows or only the agents' (`agent:<name>`) in `where`, by the SQL expression holding the author; no
 * clause for no filter. Shared by `turns.list` and `frames.list`.
 */
export const andAuthor = (where: Where, column: string, side: AuthorKind | undefined): void => {
  if (side === 'user') {
    where.and(`${column} = 'user'`);
  } else if (side === 'agent') {
    where.and(`${column} LIKE 'agent:%'`);
  }
};
