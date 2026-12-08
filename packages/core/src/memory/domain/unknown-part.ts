import { AppError } from '@onart/contracts';

import type { MemoryPartKey } from '@onart/contracts';

/** The `details.reason` of a refusal for a part the memory does not table (a graph naming a file outside the chosen variants). */
const UNKNOWN_PART_REASON = 'unknown-part';

/** The refusal for a part the memory does not know: `NOT_FOUND`, `details { reason, key }`; the key stays in the details, never in the words a person reads. */
export const unknownPartError = (key: MemoryPartKey): AppError =>
  new AppError('NOT_FOUND', 'A model part of this job is not one the studio knows how to load', {
    details: { reason: UNKNOWN_PART_REASON, key },
  });

/** True for `unknownPartError`: a job that asks for such a part can never be loaded, so it fails instead of waiting. */
export const isUnknownPartError = (error: unknown): error is AppError =>
  error instanceof AppError && error.details?.reason === UNKNOWN_PART_REASON;
