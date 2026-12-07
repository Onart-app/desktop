/** What a list of files has received and will receive, in bytes. */
export const bytesOf = (
  files: readonly { received: number; total: number }[],
): { received: number; total: number } => ({
  received: files.reduce((sum, file) => sum + file.received, 0),
  total: files.reduce((sum, file) => sum + file.total, 0),
});

/** A whole percent of `total`, which reaches 100 only when all has come; 0 with nothing to come. */
export const percentOfBytes = (received: number, total: number): number =>
  total === 0 ? 0 : Math.min(100, Math.floor((received / total) * 100));
