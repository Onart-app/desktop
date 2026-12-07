import { PROVIDERS, ProviderSchema } from '@onart/contracts';

import { invalidInput } from './failure.ts';

import type { CliFailure } from './failure.ts';

/** The help line of `--provider`; a name that is no provider is refused with the list of them. */
export const PROVIDER_FLAG_HELP = 'rows of one provider (a row’s `provider`)';

/** The refusal of a `--provider` that names no provider; `undefined` when the flag is absent or valid. */
export function providerRefusal(provider: string | undefined): CliFailure | undefined {
  return provider === undefined || ProviderSchema.safeParse(provider).success
    ? undefined
    : invalidInput(`--provider is one of ${PROVIDERS.join(', ')}`, { provider });
}

/** The `filters` entry of `--provider`, to spread into a catalog's filters: nothing when the flag is absent (checked by {@link providerRefusal}). */
export const providerFilter = (provider: string | undefined): { provider?: string[] } =>
  provider === undefined ? {} : { provider: [provider] };
