import { COLLECTION_NAME_MAX } from '@onart/contracts';

import { document } from './help-notes.ts';
import { runOnStudio } from './host.ts';
import {
  collectionAddCommand,
  collectionFramesCommand,
  collectionListCommand,
  collectionRenameCommand,
} from './collection-commands.ts';

import type { CollectionFlags } from './collection-commands.ts';
import type { CommandHost } from './host.ts';

const WORKSPACE_OPTION = [
  '--workspace <name>',
  'the workspace (default: all; the first for add)',
] as const;

/** Registers `onart collection list | add | rename | put | take`: the user's named selections of frames (selections), kept per workspace. */
export function registerCollections(host: CommandHost): void {
  const collection = host.program
    .command('collection')
    .description('selections: named selections of frames, per workspace');
  document(collection, {
    notes: ['Not a project (collection). frames.list takes `collection` to list one.'],
  });
  collection
    .command('list')
    .description('the collections with their counts of active frames')
    .option(...WORKSPACE_OPTION)
    .action(async (flags: CollectionFlags) => {
      await runOnStudio(host, (ctx) => collectionListCommand(ctx, flags));
    });
  collection
    .command('add')
    .description('add an empty collection')
    .argument('<name>', `its name, at most ${String(COLLECTION_NAME_MAX)} characters`)
    .option(...WORKSPACE_OPTION)
    .action(async (name: string, flags: CollectionFlags) => {
      await runOnStudio(host, (ctx) => collectionAddCommand(ctx, name, flags));
    });
  collection
    .command('rename')
    .description('rename a collection')
    .argument('<collection>', 'its id (col_…) or name')
    .argument('<name>', `its new name, at most ${String(COLLECTION_NAME_MAX)} characters`)
    .option(...WORKSPACE_OPTION)
    .action(async (ref: string, name: string, flags: CollectionFlags) => {
      await runOnStudio(host, (ctx) => collectionRenameCommand(ctx, ref, name, flags));
    });
  for (const change of ['put', 'take'] as const) {
    document(
      collection
        .command(change)
        .description(
          change === 'put' ? 'put frames in a collection' : 'take frames out of a collection',
        )
        .argument('<collection>', 'its id (col_…) or name')
        .argument('<ids...>', 'frm_... (one or more)')
        .option(...WORKSPACE_OPTION)
        .action(async (ref: string, ids: string[], flags: CollectionFlags) => {
          await runOnStudio(host, (ctx) =>
            collectionFramesCommand(ctx, change, { collection: ref, ids, ...flags }),
          );
        }),
      { notes: ['Apart from vote and Favorites; a version acts on its card’s main.'] },
    );
  }
}
