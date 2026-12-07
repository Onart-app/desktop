import { useQuery } from '@tanstack/vue-query';
import { ThirdPartyListSchema } from '@onart/contracts';

import type { ThirdPartyList } from '@onart/contracts';

/**
 * Reads `third-party.json`, the list the build generates and the server serves beside the SPA's pages (the same file on every
 * device). It never changes while a build runs, so it is read once.
 */
async function fetchThirdParty(): Promise<ThirdPartyList> {
  const response = await fetch(`${import.meta.env.BASE_URL}third-party.json`);
  if (!response.ok) throw new Error(`third-party.json: ${String(response.status)}`);
  return ThirdPartyListSchema.parse(await response.json());
}

/** The generated list as a query: pending while it loads, failed when the file is missing or is not a list. */
export const useThirdParty = () =>
  useQuery({ queryKey: ['third-party'], queryFn: fetchThirdParty, staleTime: Infinity });
