import type { SubmitResult } from '@onart/contracts';

/** What a submit says of the files the engine reads itself inside the job (`ownReads`): they are not in `onart memory`. */
const ownReadsWord = (result: SubmitResult): string | undefined =>
  result.ownReads === undefined
    ? undefined
    : `the engine reads ${result.ownReads.join(', ')} itself while the job runs (it is not in onart memory)`;

/** The one stderr line for a submit that is not waited for. */
export const submitNote = (result: SubmitResult): string => {
  const queued = result.jobIds.length - result.cached.length;
  const cached = result.cached.length > 0 ? `, ${String(result.cached.length)} cached` : '';
  const waiting =
    result.waitingFor === undefined
      ? ''
      : '; waiting for a model that is not in memory (onart memory shows it, onart load brings it in)';
  const own = ownReadsWord(result);
  return `turn ${result.turnId}: ${String(queued)} job(s) queued${cached}${waiting}${own === undefined ? '' : `; ${own}`}; follow with: onart jobs --turn ${result.turnId}`;
};

/**
 * A submit's answer as the caller reads it: the profile's warnings first, then the studio's, then the word for the files the
 * engine reads itself (so a waited run and the MCP's answer say it too).
 */
export const withNotes = (
  result: SubmitResult,
  profileWarnings: readonly string[],
): SubmitResult => {
  const own = ownReadsWord(result);
  return {
    ...result,
    warnings: [...profileWarnings, ...result.warnings, ...(own === undefined ? [] : [own])],
  };
};
