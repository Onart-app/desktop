import {
  CollectionIdSchema,
  CollectionSchema,
  CollectionsFramesResultSchema,
  sameName,
} from '@onart/contracts';

import { CliAbort, invalidInput, isFailure, notFound, parseFrameIds } from './failure.ts';
import { ask, askChange, succeed } from './studio-call.ts';
import { findWorkspace } from './workspace-commands.ts';

import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { Collection } from '@onart/contracts';

/** What the `onart collection` commands take besides their arguments. */
export interface CollectionFlags {
  /** `--workspace <name>`: the workspace to list or add to, or to look a collection's name up in. */
  readonly workspace?: string | undefined;
}

const workspaceIdOf = async (
  ctx: StudioContext,
  name: string | undefined,
): Promise<Collection['workspaceId'] | undefined> =>
  name === undefined ? undefined : (await findWorkspace(ctx, name)).id;

const listOf = (ctx: StudioContext, workspaceId: Collection['workspaceId'] | undefined) =>
  ask(ctx, 'collections.list', CollectionSchema.array(), (client, options) =>
    client.collections.list(workspaceId === undefined ? {} : { workspaceId }, options),
  );

/**
 * The collection a command names: an id (`col_…`) or a name (any letter case) looked up in the `--workspace` or, without it, in every
 * workspace.
 * @throws {CliAbort} `NOT_FOUND` for none, `INVALID_INPUT` when a name is in several workspaces (give its id or `--workspace`).
 */
export async function findCollection(
  ctx: StudioContext,
  ref: string,
  flags: CollectionFlags,
): Promise<Collection> {
  const all = await listOf(ctx, await workspaceIdOf(ctx, flags.workspace));
  const found = CollectionIdSchema.safeParse(ref).success
    ? all.filter((one) => one.id === ref)
    : all.filter((one) => sameName(one.name, ref));
  const [only, ...more] = found;
  if (only === undefined) {
    throw new CliAbort(
      notFound(`No collection "${ref}"; known: ${all.map((one) => one.name).join(', ')}`, {
        collection: ref,
      }),
    );
  }
  if (more.length > 0) {
    throw new CliAbort(
      invalidInput(`"${ref}" names collections of several workspaces: give its id or --workspace`, {
        collection: ref,
        ids: found.map((one) => one.id),
      }),
    );
  }
  return only;
}

/**
 * `onart collection rename <collection> <new-name> [--workspace <name>]`: the collection under its new name, unique in its workspace
 * (`collections.rename`); the answer is the collection.
 */
export async function collectionRenameCommand(
  ctx: StudioContext,
  ref: string,
  name: string,
  flags: CollectionFlags,
): Promise<CliOutcome> {
  const collection = await findCollection(ctx, ref, flags);
  const renamed = await askChange(ctx, 'collections.rename', CollectionSchema, (client, options) =>
    client.collections.rename({ id: collection.id, name }, options),
  );
  return succeed(renamed, `collection ${collection.name} is now ${renamed.name} ${renamed.id}`);
}

/** What `onart collection put | take` takes: the collection (an id or a name), the frames and the workspace to look the name up in. */
export interface CollectionFramesFlags extends CollectionFlags {
  readonly collection: string;
  readonly ids: readonly string[];
}

/** `onart collection list [--workspace <name>]`: the user's collections with their counts of active frames, `{ collections }`. */
export async function collectionListCommand(
  ctx: StudioContext,
  flags: CollectionFlags,
): Promise<CliOutcome> {
  const collections = await listOf(ctx, await workspaceIdOf(ctx, flags.workspace));
  return succeed(
    { collections },
    collections.map((one) => `${one.name} (${String(one.count)})`).join(', '),
  );
}

/** `onart collection add <name> [--workspace <name>]`: an empty collection; the answer is the collection. */
export async function collectionAddCommand(
  ctx: StudioContext,
  name: string,
  flags: CollectionFlags,
): Promise<CliOutcome> {
  const workspaceId = await workspaceIdOf(ctx, flags.workspace);
  const made = await askChange(ctx, 'collections.add', CollectionSchema, (client, options) =>
    client.collections.add(
      { name, ...(workspaceId === undefined ? {} : { workspaceId }) },
      options,
    ),
  );
  return succeed(made, `collection ${made.name} ${made.id}`);
}

/**
 * `onart collection put <collection> <frm_…>…` and `take`: frames into or out of a collection, apart from their vote and Favorites
 * (`collections.put`, `collections.take`). A version acts on its card's main. The answer is `{ collection, changed }`: the
 * collection as it is now and the ids that changed; an unknown id is `NOT_FOUND` and nothing changes then.
 */
export async function collectionFramesCommand(
  ctx: StudioContext,
  change: 'put' | 'take',
  { collection: ref, ids, ...flags }: CollectionFramesFlags,
): Promise<CliOutcome> {
  const parsed = parseFrameIds(ids);
  if (isFailure(parsed)) {
    return parsed;
  }
  const collection = await findCollection(ctx, ref, flags);
  const result = await askChange(
    ctx,
    `collections.${change}`,
    CollectionsFramesResultSchema,
    (client, options) =>
      client.collections[change]({ id: collection.id, frameIds: parsed }, options),
  );
  return succeed(
    result,
    `${String(result.changed.length)} frame(s) ${change === 'put' ? 'put in' : 'taken out of'} ${collection.name}`,
  );
}
