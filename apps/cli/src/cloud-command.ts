import { CloudSpendSchema } from '@onart/contracts';

import { ask, succeed } from './studio-call.ts';

import type { CliOutcome, StudioContext } from './studio-call.ts';

/**
 * `onart cloud spend`: this calendar month's paid calls of the cloud models and their sum, as one object: each entry is the studio's own
 * estimate of a call the provider accepted (`charged` when its frame arrived, `maybe` when it ended any other way), never the
 * provider's invoice. `limit` is the user's monthly limit when one is set. Reading only: the limit is the user's.
 */
export async function cloudSpendCommand(ctx: StudioContext): Promise<CliOutcome> {
  const month = await ask(ctx, 'cloud.spend', CloudSpendSchema, (client, options) =>
    client.cloud.spend(undefined, options),
  );
  return succeed(month, '');
}
