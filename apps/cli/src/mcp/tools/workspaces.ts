import { WORKSPACE_COLORS, WORKSPACE_ICONS } from '@onart/contracts';
import { z } from 'zod';

import { workspaceOrderCommand } from '../../order-commands.ts';
import {
  LOOK_DEFAULT,
  workspaceAddCommand,
  workspaceListCommand,
  workspaceLookCommand,
  workspacePlaceCommand,
  workspaceShowCommand,
} from '../../workspace-commands.ts';
import { checkFields, placeFields, placeFlags, requireAbsolute } from '../schemas.ts';
import { defineTool, onStudio } from '../tool-context.ts';

import type { CliOutcome } from '../../studio-call.ts';
import type { FieldRow } from '../schemas.ts';
import type { ToolContext } from '../tool-context.ts';

const ACTIONS = ['list', 'add', 'look', 'place', 'order', 'contents'] as const;

/** The fields each action takes (a field outside its row is refused). */
const WORKSPACES_FIELDS: Readonly<Record<(typeof ACTIONS)[number], FieldRow>> = {
  list: {},
  add: { required: ['name'] },
  look: { required: ['name'], optional: ['icon', 'color'] },
  place: { required: ['name'], optional: ['root', 'default'] },
  order: { required: ['name'], optional: ['to', 'before', 'after'] },
  contents: { required: ['name'] },
};

const WorkspacesInput = z.strictObject({
  action: z
    .enum(ACTIONS)
    .optional()
    .describe(
      'list (default): the workspaces. add: a new, empty workspace. look: set a workspace icon and/or colour. place: set where the workspace new projects are made (a root folder, or default: true for the default place); its existing projects stay. order: place a workspace in the own order of the workspace menu set by the user (to first or last, or before / after another workspace; it changes his order: say so). contents: what a workspace holds (projects, frames, trashed frames, references, saved texts, selections, board notes).',
    ),
  name: z
    .string()
    .optional()
    .describe(
      'With add: the new workspace name (unique, any letter case). With look, place, order or contents: the workspace.',
    ),
  icon: z
    .string()
    .optional()
    .describe(
      `With look: one of ${WORKSPACE_ICONS.join(', ')}; or material:<name> for any Material Symbols icon (material:flight; the names are listed by api_read looks.materialIcons); or ${LOOK_DEFAULT}.`,
    ),
  color: z
    .string()
    .optional()
    .describe(`With look: one of ${WORKSPACE_COLORS.join(', ')}, or ${LOOK_DEFAULT}.`),
  root: z
    .string()
    .optional()
    .describe(
      'With place: the absolute folder (WSL or Windows form) where new projects of the workspace are made.',
    ),
  ...placeFields('workspace (its name)'),
  default: z
    .boolean()
    .optional()
    .describe('With place: true goes back to the default place, <gallery>/<the workspace folder>.'),
});

/** `workspaces`: `onart workspace list | add | look | place | order | show` (action `contents`). */
export async function runWorkspaces(
  input: z.infer<typeof WorkspacesInput>,
  tool: ToolContext,
): Promise<CliOutcome> {
  const action = input.action ?? 'list';
  const refused = checkFields('workspaces', action, input, WORKSPACES_FIELDS);
  if (refused !== undefined) {
    return refused;
  }
  if (action === 'list') {
    return onStudio(tool, workspaceListCommand);
  }
  const name = input.name ?? '';
  if (action === 'place') {
    const relative = requireAbsolute('root', input.root);
    return (
      relative ??
      (await onStudio(tool, (ctx) =>
        workspacePlaceCommand(ctx, tool.io, name, { folder: input.root, default: input.default }),
      ))
    );
  }
  if (action === 'order') {
    return onStudio(tool, (ctx) => workspaceOrderCommand(ctx, name, placeFlags(input)));
  }
  if (action === 'add') {
    return onStudio(tool, (ctx) => workspaceAddCommand(ctx, name));
  }
  return action === 'contents'
    ? onStudio(tool, (ctx) => workspaceShowCommand(ctx, name))
    : onStudio(tool, (ctx) => workspaceLookCommand(ctx, name, input));
}

/** The `workspaces` tool. */
export const workspacesTool = defineTool({
  name: 'workspaces',
  title: 'Onart workspaces',
  description:
    'List the workspaces (groups of projects: the user keeps personal and work projects apart), add one (it starts with an empty default-named project), set a workspace icon and colour (action look), choose where its new projects are made (action place), place one in his own order (action order), or read what a workspace holds (action contents: its projects, frames, trashed frames, references, saved texts, selections, board notes; deleting a workspace is the user’s). Put a project in one with `projects` (add or move with `workspace`).',
  input: WorkspacesInput,
  annotations: {
    title: 'Onart workspaces',
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  run: runWorkspaces,
});
