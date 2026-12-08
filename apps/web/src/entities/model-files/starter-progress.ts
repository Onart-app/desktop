import { formatPercent, formatProgress } from '../../shared/lib/index.ts';
import { roleName } from './model-files-view.ts';

import type { StarterProgress } from '../../shared/lib/index.ts';
import type { ModelTargetFiles } from '@onart/contracts';

/**
 * The progress of one model's download (the studio's figure for all the files a job would load that are queued or running: `run`), and the
 * role of the file running now. Null while none of the model's files is queued or running.
 */
export function starterProgress(target: ModelTargetFiles | undefined): StarterProgress | null {
  const chosen = (target?.files ?? []).filter(
    (file) => file.variant === undefined || file.variant.chosen,
  );
  const running = chosen.find((file) => file.download?.state === 'downloading');
  const run = (running ?? chosen.find((file) => file.download !== undefined))?.download?.run;
  if (target === undefined || run === undefined) {
    return null;
  }
  return {
    part: running === undefined ? null : roleName(target.roles, running.role),
    amount: formatProgress(run.received, run.total),
    percent: formatPercent(run.percent),
    fraction: run.percent / 100,
  };
}
