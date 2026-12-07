import type { DownloadProgress } from '@onart/core';

/** The longest gap between two reports while bytes keep arriving. */
const MIN_GAP_MS = 500;

/**
 * Wraps a progress sink so a fast download does not flood the 10 000-event store: a report goes through when the whole percent changed or when `MIN_GAP_MS` passed since
 * the last one that went through. At most 100 percent steps plus two ticks a second.
 */
export const throttleDownloadProgress = (
  sink: ((progress: DownloadProgress) => void) | undefined,
  now: () => number,
): ((received: number, total: number) => void) => {
  let last: { percent: number; at: number } | undefined;
  return (received, total) => {
    if (sink === undefined) {
      return;
    }
    const percent = Math.min(100, Math.floor((received / total) * 100));
    const at = now();
    if (percent !== last?.percent || at - last.at >= MIN_GAP_MS) {
      last = { percent, at };
      sink({ received, total, percent });
    }
  };
};
