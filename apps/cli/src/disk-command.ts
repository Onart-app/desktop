import { StorageUsageSchema } from '@onart/contracts';

import { ask, succeed } from './studio-call.ts';

import type { CliOutcome, StudioContext } from './studio-call.ts';

/**
 * `onart disk`: what takes the disk, by kind and by drive, as one object. Every kind carries what it takes in Onart's places and
 * in read-only ones (read, never touched) with its places; every drive its total and free room and Onart's bytes on it. The bytes
 * are measured on disk by the studio's own background count: a place not counted to its end says `counting` and holds what was
 * counted so far. `items` are the rows of the user's disk section (a model file, an engine build, a project, a cache, a trash).
 * Reading only: deleting, removing a build and emptying the trashes are the user's, an agent is refused them.
 */
export async function diskCommand(ctx: StudioContext): Promise<CliOutcome> {
  const usage = await ask(ctx, 'storage.usage', StorageUsageSchema, (client, options) =>
    client.storage.usage(undefined, options),
  );
  const kinds = usage.kinds.map((total) => ({
    ...total,
    places: usage.places.filter((place) => place.kind === total.kind),
  }));
  return succeed(
    {
      measuredAt: usage.measuredAt,
      counting: usage.counting,
      kinds,
      drives: usage.drives,
      items: usage.items,
    },
    usage.counting ? 'still counting: the figures grow as places are counted' : '',
  );
}
