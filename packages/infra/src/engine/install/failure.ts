import { AppError } from '@onart/contracts';

import type { InstallFailureKind } from '@onart/contracts';

/**
 * What git, uv and Python print when they die, by the cause it names; the first row that matches wins, so the narrow
 * causes (a full drive, a missing runtime) come before the broad one (a network that did not answer).
 */
const OUTPUT_CAUSES: readonly (readonly [InstallFailureKind, RegExp])[] = [
  [
    'disk-full',
    /no space left on device|not enough space on the disk|os error 112|\bENOSPC\b|disk quota exceeded/i,
  ],
  [
    'runtime-missing',
    /dll load failed|winerror 126|specified module could not be found|vcruntime\d*|msvcp\d+/i,
  ],
  [
    'blocked',
    /access is denied|os error (?:5|32)\b|permission denied|used by another process|operation not permitted/i,
  ],
  [
    'network',
    /could not resolve host|unable to access|failed to connect|couldn't connect|connection (?:was )?(?:reset|refused|timed out|aborted|closed)|timed out|timeout|dns error|error sending request|network is unreachable|early eof|rpc failed|failed to fetch|failed to download|\bSSL\b|\bTLS\b|certificate/i,
  ],
];

/** The cause a tool's output names, or undefined when it names none we know. */
export const failureKindOfOutput = (output: string): InstallFailureKind | undefined =>
  OUTPUT_CAUSES.find(([, pattern]) => pattern.test(output))?.[0];

/** The Node error codes that name a cause on their own. */
const ERRNO_CAUSES: Readonly<Record<string, InstallFailureKind>> = {
  ENOSPC: 'disk-full',
  EACCES: 'blocked',
  EPERM: 'blocked',
  EBUSY: 'blocked',
};

/**
 * An error of the installer's own file work (copying the engine files, writing the record) as a typed failure: a Node
 * error that names a full drive or a folder that cannot be written becomes an `ENGINE_FAILED` with its `details.why`.
 * An `AppError` and anything else pass unchanged.
 */
export const withFailureKind = (error: unknown): unknown => {
  if (!(error instanceof Error) || error instanceof AppError) {
    return error;
  }
  const code: unknown = 'code' in error ? error.code : undefined;
  const why = typeof code === 'string' ? ERRNO_CAUSES[code] : undefined;
  return why === undefined
    ? error
    : new AppError('ENGINE_FAILED', error.message, {
        cause: error,
        details: { kind: 'other', why },
      });
};
