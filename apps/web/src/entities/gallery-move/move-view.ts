import { w } from '../../shared/i18n/index.ts';
import {
  formatPercent,
  formatProgress,
  groupDigits,
  percentOfBytes,
} from '../../shared/lib/index.ts';

import type { FolderMoveKind, FolderMoveStatus, GalleryMoveStatus } from '@onart/contracts';

const words = () => w().web.entities.galleryMove;

/** The state of a folder's move: the gallery's own (`gallery.status`) or the models' or engine's (`folders.status`). */
export type AnyMoveStatus = GalleryMoveStatus | FolderMoveStatus;
/** A move in progress. */
type MovingStatus = Extract<AnyMoveStatus, { state: 'moving' }>;
/** A move that stopped with the folder in force untouched. */
type FailedStatus = Extract<AnyMoveStatus, { state: 'failed' }>;

/** The folder a move covers: the gallery's own status carries no `kind`. */
const moveKindOf = (status: AnyMoveStatus): FolderMoveKind =>
  'kind' in status ? status.kind : 'gallery';

/** «1 проєкт», «3 проєкти», «5 проєктів». */
export const projectCount = (count: number): string =>
  `${groupDigits(count)} ${w().web.shared.lib.plural.collection(count)}`;

/**
 * How far the copy is, 0..1 (by bytes; by files when the move is only empty files); a switch and a clear are full; the engine's
 * rebuild, which counts nothing, is `null` (the bar does not say how far).
 */
export function progressValue(status: MovingStatus): number | null {
  if (status.phase === 'switching' || status.phase === 'clearing') {
    return 1;
  }
  if (status.bytes > 0) {
    return status.bytesDone / status.bytes;
  }
  if (status.files > 0) {
    return status.filesDone / status.files;
  }
  return status.phase === 'rebuilding' ? null : 0;
}

/** The line of a running move: what it does on the left, the bytes done of the total and the percent on the right (none before a byte counts). */
export interface ProgressLine {
  label: string;
  figures: string[];
}

/**
 * The line of a running move (ui-controls): «Перевірка файлів» while the files are read and compared, «Перенесення | 1,1 з 3,9GB | 28%»
 * while they are copied, «Збирання рушія в новій теці» while the engine is built at the new folder, «Перемикання» while the folder in
 * force changes, «Очищення старої теки» while the old files are deleted.
 */
export function progressLine(status: MovingStatus): ProgressLine {
  switch (status.phase) {
    case 'checking':
      return { label: words().checking, figures: [] };
    case 'rebuilding':
      return { label: words().rebuilding, figures: [] };
    case 'switching':
      return { label: w().web.entities.environment.llamaSteps.switch, figures: [] };
    case 'clearing':
      return { label: words().clearing, figures: [] };
    default:
      return {
        label: words().moving,
        figures:
          status.bytes > 0
            ? [
                formatProgress(status.bytesDone, status.bytes),
                formatPercent(percentOfBytes(status.bytesDone, status.bytes)),
              ]
            : [],
      };
  }
}

/** Whether «Зупинити» can still stop the move: only the models' and engine's, until the folder in force switches. */
export const isCancellable = (status: MovingStatus): boolean =>
  'cancellable' in status && status.cancellable;

/** What a failed move shows: why, and what a retry sends. A move the user stopped shows nothing (`stopped`): the row returns to rest. */
export interface FailedView {
  /** «Галерея змінилась під час копіювання» or «Не вдалося скопіювати»; the studio's own English line is never shown. */
  reason: string;
  /** The user stopped it: the old folder stays in use and there is no result to tell. */
  stopped: boolean;
  /** The same `from` and `to` again. */
  retry: { from: string; to: string };
}

/** The reason line of a failed move, by its cause and the folder. */
function reasonOf(status: FailedStatus): string {
  if (status.cause === 'copy' || status.cause === 'cancelled') {
    return words().copyFailed;
  }
  return moveKindOf(status) === 'gallery' ? words().changed : words().changedFolder;
}

/** The view of a failed move. */
export function failedView(status: FailedStatus): FailedView {
  return {
    reason: reasonOf(status),
    stopped: status.cause === 'cancelled',
    retry: { from: status.from, to: status.to },
  };
}
