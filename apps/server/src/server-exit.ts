import { AppError } from '@onart/contracts';

/**
 * Exit codes of the studio process beyond 0 (stopped) and 1 (any start failure). They sit above
 * 10, which `node-guard.ts` uses for a wrong Node, so the launcher can tell why a server it
 * started died without reading its log.
 */
export const SERVER_EXIT_CODES = {
  /** The database holds migrations this build does not know: it was written by a newer version. */
  databaseNewer: 11,
  /** The first start after an update could not migrate the database; the copies taken before the update were put back. */
  migrationFailed: 12,
} as const;

/** The exit code `main.ts` ends with for the start failure `error` (1 unless it has a code of its own). */
export const serverExitCodeFor = (error: unknown): number => {
  if (!(error instanceof AppError) || error.code !== 'CONFLICT') {
    return 1;
  }
  switch (error.details?.reason) {
    case 'database-newer':
      return SERVER_EXIT_CODES.databaseNewer;
    case 'migration-failed':
      return SERVER_EXIT_CODES.migrationFailed;
    default:
      return 1;
  }
};
