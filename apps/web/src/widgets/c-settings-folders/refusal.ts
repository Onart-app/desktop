import { isRecord } from '@onart/contracts';

import { invalidFolderLine } from '../../entities/settings/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { formatGb } from '../../shared/lib/index.ts';

/** How a refused `settings.set` / `gallery.move` reads: a line under the row, plus what the app should refetch. */
export interface FolderRefusal {
  text: string;
  /** `status`: the move already runs, read it again; `queue`: the queue is not empty, read it again. */
  refetch?: 'status' | 'queue';
  /** The line is a state of the studio, not of this row: it is told in a toast, never under the row. */
  toast?: true;
}

/** Whether the studio refused a move because the old folder holds nothing of ours: the new folder is then used at once. */
export const isNothingToMove = (error: unknown): boolean =>
  isRecord(error) &&
  error.code === 'CONFLICT' &&
  isRecord(error.data) &&
  error.data.reason === 'nothing-to-move';

const silent = (): string => w().common.backendSilent;

const t = () => w().web.widgets.cSettingsFolders.refusal;

const numberOf = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/** «Бракує місця: треба 18,2GB, вільно 3,1GB». */
function lowDiskLine(data: Record<string, unknown>): string {
  const need = numberOf(data.needBytes);
  const free = numberOf(data.freeBytes);
  return need === null || free === null
    ? t().lowDisk
    : t().lowDiskSizes(formatGb(need), formatGb(free));
}

/**
 * Reads a refused `settings.set` or `gallery.move` as the line to show under the row, from the error's `code` and
 * typed `data` (the studio's `details`), never from its English message. `typed` is what the user typed (the drive
 * letter in «Диск C: системний»). An `INVALID_INPUT` with no reason is the schema's «not a Windows path»: «Неповний шлях».
 * A conflict says why the move cannot start now; anything else is «Бекенд не відповідає».
 */
export function refusalOf(error: unknown, typed: string): FolderRefusal {
  const code = isRecord(error) ? error.code : undefined;
  const data = isRecord(error) && isRecord(error.data) ? error.data : {};
  if (code === 'INVALID_INPUT') {
    return { text: invalidFolderLine(data, typed) ?? silent() };
  }
  return code === 'CONFLICT' ? conflictOf(data) : { text: silent() };
}

/** Why a move cannot start now, from the conflict's typed `data`. */
function conflictOf(data: Record<string, unknown>): FolderRefusal {
  switch (data.reason) {
    case 'low-disk':
      return { text: lowDiskLine(data) };
    case 'running':
      return { text: t().running, refetch: 'status', toast: true };
    case 'busy':
      return { text: w().web.widgets.cSettingsFolders.queueBusy, refetch: 'queue' };
    case 'not-owned':
      return { text: t().notOwned };
    case 'shared':
      return { text: typeof data.by === 'string' ? t().shared(data.by) : silent() };
    default:
      return { text: silent() };
  }
}
