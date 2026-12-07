import { w } from '../../shared/i18n/index.ts';
import {
  failureLine,
  formatGb,
  HUB_DOWNLOAD_REFUSALS,
  refusalData,
} from '../../shared/lib/index.ts';

const numberOf = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/** One key of a failed call's `data` (the studio's `details`), or undefined. */
function detailOf(error: unknown, key: string): unknown {
  const data = refusalData(error);
  return typeof data === 'object' && data !== null && key in data
    ? (data as Record<string, unknown>)[key]
    : undefined;
}

const words = () => w().web.entities.modelFiles;

function lowDiskLine(error: unknown): string[] {
  const need = numberOf(detailOf(error, 'needBytes'));
  const free = numberOf(detailOf(error, 'freeBytes'));
  return need === null || free === null
    ? [failureLine('low-disk')]
    : [words().needs(formatGb(need)), w().web.shared.lib.fitWords.free(formatGb(free))];
}

function shadowedLine(
  error: unknown,
  nameOf: (target: string, role: string) => string | undefined,
): string[] {
  const target = detailOf(error, 'target');
  const role = detailOf(error, 'role');
  const name =
    typeof target === 'string' && typeof role === 'string' ? nameOf(target, role) : undefined;
  return [words().shadowed(name ?? words().file)];
}

/**
 * Why `models.download` refused, as the parts of one fact line (the page joins them with a thin hairline), read from
 * the failed call's `data` (the studio's `details`), never from its English message. `nameOf` finds a file's name
 * for a `shadowed` refusal (it carries the target and role).
 */
export function refusalOf(
  error: unknown,
  nameOf: (target: string, role: string) => string | undefined,
): string[] {
  switch (detailOf(error, 'reason')) {
    case 'no-model-root':
      return [HUB_DOWNLOAD_REFUSALS['no-model-root']];
    case 'stopping':
      return [HUB_DOWNLOAD_REFUSALS.stopping];
    case 'low-disk':
      return lowDiskLine(error);
    case 'shadowed':
      return shadowedLine(error, nameOf);
    case 'stale':
      return [words().stale];
    case 'installed':
      return [words().installedOther];
    case 'not-runnable':
      return [words().notRunnable];
    case 'offline':
      return [HUB_DOWNLOAD_REFUSALS.offline];
    case 'path':
      return [HUB_DOWNLOAD_REFUSALS.path];
    default:
      return [w().common.backendSilent];
  }
}
