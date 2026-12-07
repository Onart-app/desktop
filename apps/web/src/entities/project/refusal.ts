import { ProjectRefusalSchema } from '@onart/contracts';

import { refusalData } from '../../shared/lib/index.ts';

import type { ProjectRefusal } from '@onart/contracts';

/**
 * Why `projects.rename` or `projects.delete` refused (`busy`, `name-taken`), read from the error's typed
 * `data` (the studio's `details.reason`); null for any other failure, the studio's own words never being shown.
 */
export function projectRefusalReason(error: unknown): ProjectRefusal['reason'] | null {
  const parsed = ProjectRefusalSchema.safeParse(refusalData(error));
  return parsed.success ? parsed.data.reason : null;
}
