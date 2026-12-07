import {
  CollectionIdSchema,
  PresetIdSchema,
  PresetKindSchema,
  PresetRestoreResultSchema,
  PresetSaveInputSchema,
  PresetSaveResultSchema,
  PresetSchema,
  PRESET_KINDS,
  ProfileIdSchema,
  ProjectRenameInputSchema,
  ProjectSchema,
  WorkspaceDeletedSchema,
  WorkspaceRenameInputSchema,
  WorkspaceSchema,
} from '@onart/contracts';
import { z } from 'zod';

import { findCollection } from './collection-commands.ts';
import { needsYes } from './confirm.ts';
import { invalidInput, isFailure, parseInput } from './failure.ts';
import { ownProfileOf } from './profile-commands.ts';
import { findProject } from './run-command.ts';
import { askChange, ask, succeed } from './studio-call.ts';
import { findWorkspace } from './workspace-commands.ts';

import type { CollectionFlags } from './collection-commands.ts';
import type { YesFlags } from './confirm.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';

/** `onart collection delete <collection> --yes` (`collections.delete`): the collection and its list; the frames stay. */
export async function collectionDeleteCommand(
  ctx: StudioContext,
  ref: string,
  flags: CollectionFlags & YesFlags,
): Promise<CliOutcome> {
  const refusal = needsYes(flags, 'Deleting a collection');
  if (refusal !== undefined) {
    return refusal;
  }
  const collection = await findCollection(ctx, ref, flags);
  const deleted = await askChange(
    ctx,
    'collections.delete',
    z.object({ id: CollectionIdSchema }),
    (client, options) => client.collections.delete({ id: collection.id }, options),
  );
  return succeed(deleted, `collection "${collection.name}" deleted`);
}

/** `onart project rename <slug> <name>` (`projects.rename`): the name only; the slug and the folder stay. */
export async function projectRenameCommand(
  ctx: StudioContext,
  slug: string,
  name: string,
): Promise<CliOutcome> {
  const project = await findProject(ctx, slug);
  const input = parseInput(
    ProjectRenameInputSchema,
    { id: project.id, name },
    'Invalid project name',
  );
  if (isFailure(input)) {
    return input;
  }
  const renamed = await askChange(ctx, 'projects.rename', ProjectSchema, (client, options) =>
    client.projects.rename(input, options),
  );
  return succeed(renamed, `${renamed.slug} is now called "${renamed.name}"`);
}

/** `onart project pin <slug> [--off]` (`projects.pin`): the project in the panel's pinned block, or out of it. */
export async function projectPinCommand(
  ctx: StudioContext,
  slug: string,
  flags: { readonly off?: boolean | undefined },
): Promise<CliOutcome> {
  const project = await findProject(ctx, slug);
  const pinned = flags.off !== true;
  const result = await askChange(ctx, 'projects.pin', ProjectSchema, (client, options) =>
    client.projects.pin({ id: project.id, pinned }, options),
  );
  return succeed(result, `${result.slug} ${pinned ? 'pinned' : 'unpinned'}`);
}

/** `onart workspace rename <name> <new>` (`workspaces.rename`). */
export async function workspaceRenameCommand(
  ctx: StudioContext,
  name: string,
  to: string,
): Promise<CliOutcome> {
  const workspace = await findWorkspace(ctx, name);
  const input = parseInput(
    WorkspaceRenameInputSchema,
    { id: workspace.id, name: to },
    'Invalid workspace name',
  );
  if (isFailure(input)) {
    return input;
  }
  const renamed = await askChange(ctx, 'workspaces.rename', WorkspaceSchema, (client, options) =>
    client.workspaces.rename(input, options),
  );
  return succeed(renamed, `workspace "${renamed.name}"`);
}

/** `onart workspace delete <name> --yes` (`workspaces.delete`): an empty workspace; the studio refuses one that holds anything. */
export async function workspaceDeleteCommand(
  ctx: StudioContext,
  name: string,
  flags: YesFlags,
): Promise<CliOutcome> {
  const refusal = needsYes(flags, 'Deleting a workspace');
  if (refusal !== undefined) {
    return refusal;
  }
  const workspace = await findWorkspace(ctx, name);
  const deleted = await askChange(
    ctx,
    'workspaces.delete',
    WorkspaceDeletedSchema,
    (client, options) => client.workspaces.delete({ id: workspace.id }, options),
  );
  return succeed(deleted, `workspace "${workspace.name}" deleted`);
}

/** `onart profile delete <name> [--model] --yes` (`profiles.delete`): one of the saved profiles of a model. */
export async function profileDeleteCommand(
  ctx: StudioContext,
  name: string,
  flags: YesFlags & { readonly model?: string | undefined },
): Promise<CliOutcome> {
  const refusal = needsYes(flags, 'Deleting a profile');
  if (refusal !== undefined) {
    return refusal;
  }
  const found = await ownProfileOf(ctx, name, flags.model, 'delete');
  if (isFailure(found)) {
    return found;
  }
  const deleted = await askChange(
    ctx,
    'profiles.delete',
    z.object({ id: ProfileIdSchema }),
    (client, options) => client.profiles.delete({ id: found.own.id }, options),
  );
  return succeed(deleted, `profile "${found.own.name}" of ${found.model.id} deleted`);
}

/** What `onart preset list` takes. */
export interface PresetListFlags {
  /** `prompt`, `negative` or `style`; without it all three. */
  readonly kind?: string | undefined;
  /** A project's own presets come first. */
  readonly project?: string | undefined;
}

/** `onart preset list [--kind] [--project]` (`presets.list`): the saved prompts, negatives and styles, `{ presets }`. */
export async function presetListCommand(
  ctx: StudioContext,
  flags: PresetListFlags,
): Promise<CliOutcome> {
  const kinds = PresetKindSchema.array().safeParse(
    flags.kind === undefined ? PRESET_KINDS : [flags.kind],
  );
  if (!kinds.success) {
    return invalidInput(`--kind is one of ${PRESET_KINDS.join(', ')}`, { kind: flags.kind });
  }
  const project = flags.project === undefined ? undefined : await findProject(ctx, flags.project);
  const lists = await Promise.all(
    kinds.data.map((kind) =>
      ask(ctx, 'presets.list', PresetSchema.array(), (client, options) =>
        client.presets.list({ kind, ...(project && { projectId: project.id }) }, options),
      ),
    ),
  );
  const presets = lists.flat();
  return succeed({ presets }, `${String(presets.length)} preset(s)`);
}

/** What `onart preset add` takes. */
export interface PresetAddFlags {
  readonly kind?: string | undefined;
  readonly name?: string | undefined;
  readonly project?: string | undefined;
}

/** `onart preset add <text> --kind prompt|negative|style [--name] [--project]` (`presets.save`): the same text twice is added once. */
export async function presetAddCommand(
  ctx: StudioContext,
  text: string,
  flags: PresetAddFlags,
): Promise<CliOutcome> {
  const project = flags.project === undefined ? undefined : await findProject(ctx, flags.project);
  const input = parseInput(
    PresetSaveInputSchema,
    {
      kind: flags.kind,
      text,
      ...(flags.name !== undefined && { name: flags.name }),
      ...(project && { projectId: project.id }),
    },
    `Invalid preset (--kind is one of ${PRESET_KINDS.join(', ')})`,
  );
  if (isFailure(input)) {
    return input;
  }
  const saved = await askChange(ctx, 'presets.save', PresetSaveResultSchema, (client, options) =>
    client.presets.save(input, options),
  );
  return succeed(saved, saved.duplicate ? `already saved as ${saved.preset.id}` : saved.preset.id);
}

/** `onart preset restore` (`presets.restoreBuiltin`): the seven built-in negatives written back as shipped (a deleted one made again, an edited one reset); his own texts stay. */
export async function presetRestoreCommand(ctx: StudioContext): Promise<CliOutcome> {
  const result = await askChange(
    ctx,
    'presets.restoreBuiltin',
    PresetRestoreResultSchema,
    (client, options) => client.presets.restoreBuiltin(undefined, options),
  );
  return succeed(
    result,
    result.restored.length === 0
      ? 'the built-in negatives stand as shipped'
      : `${String(result.restored.length)} built-in negative(s) restored`,
  );
}

/** `onart preset delete <id> --yes` (`presets.delete`): a saved text of the user's, for good. */
export async function presetDeleteCommand(
  ctx: StudioContext,
  id: string,
  flags: YesFlags,
): Promise<CliOutcome> {
  const refusal = needsYes(flags, 'Deleting a preset');
  if (refusal !== undefined) {
    return refusal;
  }
  const preset = PresetIdSchema.safeParse(id);
  if (!preset.success) {
    return invalidInput(`"${id}" is not a preset id (pre_…; \`onart preset list\`)`, { id });
  }
  const deleted = await askChange(
    ctx,
    'presets.delete',
    z.object({ id: PresetIdSchema }),
    (client, options) => client.presets.delete({ id: preset.data }, options),
  );
  return succeed(deleted, `preset ${id} deleted`);
}
