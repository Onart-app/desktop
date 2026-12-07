import {
  ProjectSchema,
  SettingsGetResultSchema,
  sameName,
  WorkspaceAddInputSchema,
  WorkspaceContentsSchema,
  WorkspaceSetLookInputSchema,
  WorkspaceSetStorageInputSchema,
  WorkspaceSchema,
  workspacePlace,
} from '@onart/contracts';

import { CliAbort, invalidInput, isFailure, notFound, parseInput } from './failure.ts';
import { windowsFolder } from './path-input.ts';
import { findProject } from './run-command.ts';
import { ask, askChange, succeed } from './studio-call.ts';

import type { CliEnvironment } from './environment.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { Workspace } from '@onart/contracts';

/** The workspaces of the studio, as an agent sees them (the anonymous session never appears). */
export const studioWorkspaces = (ctx: StudioContext): Promise<Workspace[]> =>
  ask(ctx, 'workspaces.list', WorkspaceSchema.array(), (client, options) =>
    client.workspaces.list(undefined, options),
  );

/**
 * The workspace called `name` (any letter case).
 * @throws {CliAbort} `NOT_FOUND` (exit 1) when the studio has none, naming the ones it has.
 */
export async function findWorkspace(ctx: StudioContext, name: string): Promise<Workspace> {
  const workspaces = await studioWorkspaces(ctx);
  const found = workspaces.find((one) => sameName(one.name, name));
  if (found === undefined) {
    throw new CliAbort(
      notFound(`No workspace "${name}"; known: ${workspaces.map((one) => one.name).join(', ')}`, {
        workspace: name,
      }),
    );
  }
  return found;
}

/** `onart workspace list`: the workspaces in their order, `{ workspaces }`. */
export async function workspaceListCommand(ctx: StudioContext): Promise<CliOutcome> {
  const workspaces = await studioWorkspaces(ctx);
  return succeed({ workspaces }, workspaces.map((one) => one.name).join(', '));
}

/** `onart workspace add <name>`: a new, empty workspace; the answer is the workspace. */
export async function workspaceAddCommand(ctx: StudioContext, name: string): Promise<CliOutcome> {
  const input = parseInput(WorkspaceAddInputSchema, { name }, 'Invalid workspace');
  if (isFailure(input)) {
    return input;
  }
  const workspace = await askChange(ctx, 'workspaces.add', WorkspaceSchema, (client, options) =>
    client.workspaces.add(input, options),
  );
  return succeed(workspace, `workspace ${workspace.name}`);
}

/**
 * `onart project move <slug> --workspace <name>`: the project's row moves to that workspace; its folder and files stay where
 * they are. The answer is the project.
 */
export async function projectMoveCommand(
  ctx: StudioContext,
  slug: string,
  workspaceName: string,
): Promise<CliOutcome> {
  const project = await findProject(ctx, slug);
  const workspace = await findWorkspace(ctx, workspaceName);
  const moved = await askChange(ctx, 'workspaces.moveProject', ProjectSchema, (client, options) =>
    client.workspaces.moveProject({ projectId: project.id, workspaceId: workspace.id }, options),
  );
  return succeed(moved, `project ${moved.slug} is in workspace ${workspace.name}`);
}

/** The word that puts a workspace's icon or colour back to its default (`null` on the wire). */
export const LOOK_DEFAULT = 'default';

/** A workspace's look as the CLI and MCP take it: names from the contracts' lists, or `default`. */
export interface WorkspaceLookOptions {
  icon?: string | undefined;
  color?: string | undefined;
}

const lookValue = (value: string | undefined): string | null | undefined =>
  value === LOOK_DEFAULT ? null : value;

/**
 * `onart workspace look <name> --icon <name> --color <name>`: the icon and/or colour of a workspace; a field left out
 * stays, `default` puts it back. The answer is the workspace.
 */
export async function workspaceLookCommand(
  ctx: StudioContext,
  name: string,
  options: WorkspaceLookOptions,
): Promise<CliOutcome> {
  const workspace = await findWorkspace(ctx, name);
  const input = parseInput(
    WorkspaceSetLookInputSchema,
    {
      id: workspace.id,
      ...(options.icon !== undefined && { icon: lookValue(options.icon) }),
      ...(options.color !== undefined && { color: lookValue(options.color) }),
    },
    'Invalid workspace look',
  );
  if (isFailure(input)) {
    return input;
  }
  const styled = await askChange(ctx, 'workspaces.setLook', WorkspaceSchema, (client, request) =>
    client.workspaces.setLook(input, request),
  );
  return succeed(
    styled,
    `workspace ${styled.name}: ${styled.icon ?? LOOK_DEFAULT}, ${styled.color ?? LOOK_DEFAULT}`,
  );
}

/**
 * `onart workspace place <name> <folder>` or `<name> --default`: where the workspace's new projects are
 * made, a folder of the PC (any path form, translated here) or the default `<gallery>/<folder>`. Projects it already has stay
 * where they are. The answer is the workspace and its `place` in force.
 */
export async function workspacePlaceCommand(
  ctx: StudioContext,
  io: CliEnvironment,
  name: string,
  place: { folder?: string | undefined; default?: boolean | undefined },
): Promise<CliOutcome> {
  if ((place.folder === undefined) === (place.default !== true)) {
    return invalidInput('Give a folder, or --default to go back to the default place', {
      workspace: name,
    });
  }
  const root = place.folder === undefined ? null : windowsFolder(io, place.folder, 'folder');
  if (typeof root === 'object' && root !== null) {
    return root;
  }
  const workspace = await findWorkspace(ctx, name);
  const input = parseInput(
    WorkspaceSetStorageInputSchema,
    { id: workspace.id, root },
    'Invalid folder',
  );
  if (isFailure(input)) {
    return input;
  }
  const placed = await askChange(ctx, 'workspaces.setStorage', WorkspaceSchema, (client, options) =>
    client.workspaces.setStorage(input, options),
  );
  const settings = await ask(ctx, 'settings.get', SettingsGetResultSchema, (client, options) =>
    client.settings.get(undefined, options),
  );
  const where = workspacePlace(placed, settings.pathsInForce.gallery);
  return succeed(
    { ...placed, place: where },
    `workspace ${placed.name}: the place of its new projects is set`,
  );
}

/**
 * `onart workspace show <name>`: what the workspace holds, counted now (`workspaces.contents`): its live `projects`, their
 * active `frames`, the `trashed` frames of its projects and of its deleted projects, the `refs` (imported reference
 * images), the saved `texts`, its selections (`selections`), the `notes` of its board and the `outside` projects rooted outside the gallery
 * folder. A read: deleting a workspace is the user's. The answer carries the workspace's `id` and `name`.
 */
export async function workspaceShowCommand(ctx: StudioContext, name: string): Promise<CliOutcome> {
  const workspace = await findWorkspace(ctx, name);
  const contents = await ask(
    ctx,
    'workspaces.contents',
    WorkspaceContentsSchema,
    (client, options) => client.workspaces.contents({ id: workspace.id }, options),
  );
  return succeed(
    { id: workspace.id, name: workspace.name, ...contents },
    `workspace ${workspace.name}: ${String(contents.projects)} projects, ${String(contents.frames)} frames, ${String(contents.trashed)} in the trash, ${String(contents.refs)} references, ${String(contents.texts)} saved texts, ${String(contents.selections)} selections, ${String(contents.notes)} board notes`,
  );
}
