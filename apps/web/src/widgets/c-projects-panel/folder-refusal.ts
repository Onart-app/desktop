import { isRecord } from '@onart/contracts';

import { conflictLine } from '../../shared/lib/index.ts';
import { invalidFolderLine } from '../../entities/settings/index.ts';

/**
 * What a refused call that names a folder reads as, from the error's typed `data` (`details`), never its English message: the
 * call's own `lines` by reason, the conflicts as `conflictLine` words them, the judge's reasons as the settings' folder rows
 * do, else `fallback`. `typed` is the folder the user chose (the drive letter in «Диск C: системний»).
 */
export function folderRefusalLine(
  error: unknown,
  typed: string,
  lines: Readonly<Record<string, string>>,
  fallback: string,
): string {
  const data = isRecord(error) && isRecord(error.data) ? error.data : {};
  const reason = typeof data.reason === 'string' ? data.reason : null;
  return (
    (reason !== null && Object.hasOwn(lines, reason) ? lines[reason] : undefined) ??
    conflictLine(reason) ??
    invalidFolderLine(data, typed) ??
    fallback
  );
}
