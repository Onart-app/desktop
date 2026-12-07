import { AppError } from '@onart/contracts';

/** A page cursor this studio issues: a row id of at most 15 digits. */
const CURSOR = /^\d{1,15}$/;

/**
 * Refuses a page cursor a client sent that this studio did not issue (a cursor is data from outside, never trusted);
 * no cursor (the first page) passes.
 * @throws {AppError} `INVALID_INPUT` with `details.cursor` when the cursor is not one this studio issued.
 */
export const requireIssuedCursor = (cursor: string | undefined): void => {
  if (cursor !== undefined && !CURSOR.test(cursor)) {
    throw new AppError('INVALID_INPUT', 'The cursor is not one this studio issued', {
      details: { cursor },
    });
  }
};

/**
 * A page cursor of an ordered list: `p:<position>:<row id>`, the position possibly negative. The position is a
 * project's own order, or the time a frame entered the trash (epoch ms).
 */
const ORDER_CURSOR = /^p:(-?\d{1,15}):(\d{1,15})$/;

/** The cursor after a row of an ordered list. */
export const orderCursor = (position: number, rid: number): string =>
  `p:${String(position)}:${String(rid)}`;

/**
 * Reads the cursor of an ordered list; no cursor (the first page) is `undefined`. A cursor of the other
 * kind (a bare row id) is refused like one this studio did not issue.
 * @throws {AppError} `INVALID_INPUT` with `details.cursor`.
 */
export const parseOrderCursor = (
  cursor: string | undefined,
): { position: number; rid: number } | undefined => {
  if (cursor === undefined) {
    return undefined;
  }
  const match = ORDER_CURSOR.exec(cursor);
  if (match === null) {
    throw new AppError('INVALID_INPUT', 'The cursor is not one this studio issued for this list', {
      details: { cursor },
    });
  }
  return { position: Number(match[1]), rid: Number(match[2]) };
};
