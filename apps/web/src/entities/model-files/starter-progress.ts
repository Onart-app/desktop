import { w } from '../../shared/i18n/index.ts';
import { formatPercent, formatProgress } from '../../shared/lib/index.ts';
import { roleName } from './model-files-view.ts';

import type { SlotView } from '../../shared/lib/index.ts';
import type { StarterProgress } from '../../shared/ui/index.ts';
import type { ModelTargetFiles } from '@onart/contracts';

/** What the download button of a starter row says: «Встановлено» once the model is here, else its running word, else its size. */
export function starterCaption(state: SlotView, size: string): string {
  return state.action === 'installed'
    ? w().web.pages.pSettings.firstRun.starter.installed
    : (state.word ?? size);
}

/** The left side of the line under a starter row while it downloads: «Завантаження: кодувальник тексту». */
export const starterNote = (progress: StarterProgress | null): string =>
  w().web.pages.pSettings.firstRun.starter.downloading(progress?.part ?? null);

/**
 * The progress of one model over the files a job would load (the chosen variant of each role), whole: the bytes that are here or have arrived
 * of the bytes all of them promise, and the role of the file running now. Null while none of the model's files is queued or running.
 */
export function starterProgress(target: ModelTargetFiles | undefined): StarterProgress | null {
  const chosen = (target?.files ?? []).filter(
    (file) => file.variant === undefined || file.variant.chosen,
  );
  if (target === undefined || !chosen.some((file) => file.download !== undefined)) {
    return null;
  }
  const total = chosen.reduce((sum, file) => sum + file.bytes, 0);
  const received = chosen.reduce(
    (sum, file) =>
      sum + (file.status.state === 'present' ? file.bytes : (file.download?.received ?? 0)),
    0,
  );
  const running = chosen.find((file) => file.download?.state === 'downloading');
  const fraction = total === 0 ? 0 : Math.min(1, received / total);
  return {
    part: running === undefined ? null : roleName(target.roles, running.role),
    amount: formatProgress(received, total),
    percent: formatPercent(Math.floor(fraction * 100)),
    fraction,
  };
}
