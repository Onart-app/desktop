import { PATH_REFUSAL_WHATS } from '@onart/contracts';

import { w } from '../i18n/index.ts';

import type { PathRefusalWhat } from '@onart/contracts';

const isWhat = (value: unknown): value is PathRefusalWhat =>
  (PATH_REFUSAL_WHATS as readonly unknown[]).includes(value);

/** The drive letter the user typed (`z:\x` → `Z`), else the system drive's. */
const driveOf = (typed: string): string => /^([A-Za-z]):/.exec(typed)?.[1]?.toUpperCase() ?? 'C';

/**
 * The typed refusal of a folder as one Ukrainian line, shared by every place that names a folder («Теки», «Застосунок», the engine's
 * install): `reason` and `what` are the studio's typed `details`, `typed` is the folder (the drive letter in «Диск C: системний»).
 * Undefined for a reason this wording has no word for; the studio's English text is never shown.
 */
export function pathReasonLine(reason: unknown, what: unknown, typed: string): string | undefined {
  const t = w().web.entities.settings.path;
  if (reason === 'system-drive') {
    return t.systemDrive(driveOf(typed));
  }
  if (reason === 'no-drive') {
    return t.noDrive(driveOf(typed));
  }
  if (reason === 'inside' || reason === 'holds') {
    const words: Readonly<Record<PathRefusalWhat, string>> =
      reason === 'inside' ? t.inside : t.holds;
    return isWhat(what) ? words[what] : undefined;
  }
  const plain: Readonly<Record<string, string>> = t.plain;
  return typeof reason === 'string' && Object.hasOwn(plain, reason) ? plain[reason] : undefined;
}

/**
 * The line of a folder the schema or the judge refused (`INVALID_INPUT`'s typed `details`): no reason with the schema's
 * `issues` is «Неповний шлях» (not a Windows path), else the judge's reason through `pathReasonLine`. Undefined when
 * nothing here words it. The one owner of «Неповний шлях», for every call that takes a folder.
 */
export function invalidFolderLine(
  data: Record<string, unknown>,
  typed: string,
): string | undefined {
  if (data.reason === undefined) {
    return Array.isArray(data.issues) ? w().web.entities.settings.path.incomplete : undefined;
  }
  return pathReasonLine(data.reason, data.what, typed);
}
