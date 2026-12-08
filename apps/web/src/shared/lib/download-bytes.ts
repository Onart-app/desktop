import { fractionPercent } from './percent.ts';

/** What a list of files has received and will receive, in bytes. */
export const bytesOf = (
  files: readonly { received: number; total: number }[],
): { received: number; total: number } => ({
  received: files.reduce((sum, file) => sum + file.received, 0),
  total: files.reduce((sum, file) => sum + file.total, 0),
});

/**
 * A whole percent of `total` (floored, `fractionPercent` is the one door from a fraction to a percent), which reaches 100 only when all
 * has come; 0 with nothing to come. The one place bytes become a percent.
 */
export const percentOfBytes = (received: number, total: number): number =>
  fractionPercent(received / total);
