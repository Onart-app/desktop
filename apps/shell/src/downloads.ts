/**
 * What the shell does about the downloads of its window: a frame's «Зберегти як…» is an `<a download>` click, which
 * Electron answers with a save dialog and a `will-download`. The shell logs how each download ended; one that broke (interrupted, or
 * cancelled after a path was chosen, e.g. while the backend restarted) leaves its empty file behind, so the shell removes that file,
 * and only that path and only at 0 bytes, and tells the page, which says so in a toast. The user cancelling the save dialog (no path
 * was ever chosen) is his own act: logged, never told.
 */
import { SAVE_FAILED_CHANNEL } from './bridge.ts';
import { errorText } from './shell-log.ts';

import type { DownloadState, SavedFilesPort, ShellDownload, ShellWindow } from './ports.ts';
import type { ShellLog } from './shell-log.ts';

/** Whether a download ended by the user's own cancel of the save dialog: cancelled with no path ever chosen. */
const cancelledByLead = (state: DownloadState, savePath: string): boolean =>
  state === 'cancelled' && savePath === '';

/** Removes the empty file a broken download left at its save path; whether it did. A path of none, or a file that holds bytes, stays. */
async function removeLeftover(
  savePath: string,
  files: SavedFilesPort,
  log: ShellLog,
): Promise<boolean> {
  if (savePath === '') return false;
  try {
    return await files.removeIfEmpty(savePath);
  } catch (error) {
    log.warn('download-cleanup-failed', { reason: errorText(error) });
    return false;
  }
}

/** Handles the end of one download: the log line, and for a broken one the cleanup and the page's note. */
async function ended(
  download: ShellDownload,
  state: DownloadState,
  parts: { window: ShellWindow; files: SavedFilesPort; log: ShellLog },
): Promise<void> {
  const { window, files, log } = parts;
  const savePath = download.savePath();
  // the file's name is never logged: a saved frame of the anonymous session would leave a trace of itself in the shell's log
  const fields = { state, bytes: download.receivedBytes() };
  if (state === 'completed' || cancelledByLead(state, savePath)) {
    log.info('download-ended', fields);
    return;
  }
  const removed = await removeLeftover(savePath, files, log);
  log.warn('download-failed', { ...fields, removed });
  window.send(SAVE_FAILED_CHANNEL, null);
}

/** The saves of the window in flight now: a stop of the backend would break each of them, so the warning before it counts them. */
export interface SaveTally {
  /** How many downloads have started and not ended. */
  active: number;
}

/** A tally with no save in flight. */
export const createSaveTally = (): SaveTally => ({ active: 0 });

/**
 * Watches the downloads of `window`: counts the ones in flight in `tally`, logs each one's end to `log`, and for a broken one
 * removes its empty file (through `files`) and pushes {@link SAVE_FAILED_CHANNEL} to the page. Call it once per window.
 */
export function watchDownloads(
  window: ShellWindow,
  files: SavedFilesPort,
  log: ShellLog,
  tally: SaveTally = createSaveTally(),
): void {
  window.onDownload((download) => {
    tally.active += 1;
    download.onDone((state) => {
      tally.active -= 1;
      void ended(download, state, { window, files, log });
    });
  });
}
