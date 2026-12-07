import { oc } from '@orpc/contract';

import { ERROR_CODES, ERROR_HTTP_STATUS, ErrorDetailsSchema } from './errors.ts';

import type { ErrorCode } from './errors.ts';

const OptionalDetails = ErrorDetailsSchema.optional();

type AppErrorMap = {
  [K in ErrorCode]: { status: (typeof ERROR_HTTP_STATUS)[K]; data: typeof OptionalDetails };
};

/** Every `AppError` code as an oRPC error, so the typed client narrows on `error.code`. */
const appErrors = Object.fromEntries(
  Object.values(ERROR_CODES).map((code) => [
    code,
    { status: ERROR_HTTP_STATUS[code], data: OptionalDetails },
  ]),
) as AppErrorMap;

/** The root of every procedure of the contract (`api.ts`, `api-catalogs.ts`): it carries the typed errors. */
export const base = oc.errors(appErrors);
