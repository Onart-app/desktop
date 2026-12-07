import type { HubFileState } from '@onart/contracts';

// A repo's download as one figure for its row: every file of it in the queue, whatever quant or file the user started. Pure.

/** A repo's progress: the bytes read so far and the bytes of every file in flight. */
export interface RepoDownload {
  readonly received: number;
  readonly total: number;
  /** `received` of `total` as a whole percent. */
  readonly percent: number;
}

/**
 * The progress of the files of one repo that are queued or running: a running file counts its bytes so far, a queued one none; the
 * total is the size of all of them. `undefined` when none is in flight, so a row without a download says nothing.
 */
export function repoDownloadOf(
  files: readonly { readonly bytes: number; readonly state: HubFileState }[],
): RepoDownload | undefined {
  let received = 0;
  let total = 0;
  let inFlight = false;
  for (const { bytes, state } of files) {
    if (state.state === 'downloading') {
      inFlight = true;
      received += state.received;
      total += Math.max(bytes, state.total);
    } else if (state.state === 'queued') {
      inFlight = true;
      total += bytes;
    }
  }
  return inFlight
    ? {
        received,
        total,
        percent: total === 0 ? 0 : Math.min(100, Math.floor((received * 100) / total)),
      }
    : undefined;
}
