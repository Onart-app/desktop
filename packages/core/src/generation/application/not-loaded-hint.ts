import { partLoadType } from '@onart/contracts';

import type { MemoryConfig } from '../../memory/index.ts';
import type { MemoryPart } from '@onart/contracts';

/**
 * The `hint` of a `MODEL_NOT_LOADED` refusal: the load that fixes it, and, when some switch of «Автоматично» is on while the
 * group of a missing part is off (diffusion on, its encoder and VAE in `aux` off), the setting that loads that group by itself,
 * so the caller does not read the refusal as «Автоматично» being broken. `missing` are the parts no switch loads; a part
 * names its group by its own load type, else by its role.
 */
export const notLoadedHint = (
  load: string,
  missing: readonly Pick<MemoryPart, 'role' | 'loadType'>[],
  switches: ReturnType<MemoryConfig['autoLoad']> | undefined,
): string => {
  if (switches === undefined || !Object.values(switches).some(Boolean)) {
    return load;
  }
  const groups = [...new Set(missing.map((part) => partLoadType(part)))];
  return `${load}, or turn on ${groups.map((group) => `memory.autoLoad.${group}`).join(' and ')}`;
};
