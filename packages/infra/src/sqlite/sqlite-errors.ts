import { AppError } from '@onart/contracts';

/** SQLite's message for a UNIQUE or PRIMARY KEY violation. */
const UNIQUE = /UNIQUE constraint failed|PRIMARY KEY/;

/**
 * Runs a write and converts SQLite's failures at the boundary: a unique
 * violation becomes `CONFLICT` with `conflict`'s message, anything else `INTERNAL`.
 */
export const writeOrThrow = (write: () => void, conflict: string, details: object): void => {
  try {
    write();
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    if (UNIQUE.test(text)) {
      throw new AppError('CONFLICT', conflict, { details: { ...details }, cause: error });
    }
    throw new AppError('INTERNAL', `Database write failed: ${text}`, {
      details: { ...details },
      cause: error,
    });
  }
};
