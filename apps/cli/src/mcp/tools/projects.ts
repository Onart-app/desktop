import { ModelIdSchema, ProjectIdSchema, SlugSchema } from '@onart/contracts';
import { z } from 'zod';

import {
  projectAddCommand,
  projectDeleteCommand,
  projectListCommand,
  projectShowCommand,
  projectRelocateCommand,
  projectUndeleteCommand,
} from '../../manage-commands.ts';
import { projectOrderCommand, projectTimeOrderCommand } from '../../order-commands.ts';
import { projectMoveCommand } from '../../workspace-commands.ts';
import { checkFields, placeFields, placeFlags, requireAbsolute } from '../schemas.ts';
import { defineTool, onStudio } from '../tool-context.ts';

import type { CliOutcome } from '../../studio-call.ts';
import type { FieldRow } from '../schemas.ts';
import type { ToolContext } from '../tool-context.ts';

const ACTIONS = [
  'list',
  'contents',
  'add',
  'relocate',
  'move',
  'order',
  'time_order',
  'delete',
  'undelete',
] as const;

/** The fields each action takes (a field outside its row is refused). */
export const PROJECTS_FIELDS: Readonly<Record<(typeof ACTIONS)[number], FieldRow>> = {
  list: {},
  contents: { required: ['slug'] },
  add: { required: ['slug'], optional: ['root', 'name', 'model', 'workspace'] },
  relocate: { required: ['slug', 'root'] },
  move: { required: ['slug', 'workspace'] },
  order: { required: ['slug'], optional: ['to', 'before', 'after', 'pin', 'unpin'] },
  time_order: { required: ['slug'] },
  delete: { required: ['slug'] },
  undelete: { required: ['id'] },
};

const ProjectsInput = z.strictObject({
  action: z
    .enum(ACTIONS)
    .optional()
    .describe(
      'list (default): the projects, each with its workspace. contents: what a delete for good of a project would take, counted now (its active frames, references and saved texts; the trashed frames stay in the trash). add: register a project whose frames go under root (default: the place of the workspace, see action place of `workspaces`). relocate: point a project at the folder that now holds its files (the user moved them): its rows and sidecars follow, nothing moves on disk; a folder with none of its files is refused. move: put an existing project in another workspace (its folder stays). order: place a project in the own order of the panel set by the user (to first or last, or before / after another project, inside its section of its workspace); pin or unpin puts it in or out of Pinned. time_order: give the frames of a project the time order back, newest first, in place of the own order the user set for its gallery (it replaces his order: say so); the answer has was, its frames in the order they stood in (empty when none moved); `api_change` `frames.arrange` with projectId and order = was puts them back exactly. delete: send a project to the trash (its frames enter the trash, the rest stays; the answer has the project id and the trashed frame ids; deleting for good is for the user to do). undelete: bring a project back from the trash by its id (its frames stay in the trash: restore them with `api_change` `frames.restore` and the trashed ids).',
    ),
  slug: SlugSchema.optional().describe(
    'With add: the new project slug (lowercase, dashes). With contents, relocate, move, order, time_order or delete: the project.',
  ),
  id: ProjectIdSchema.optional().describe(
    'With undelete: the id (prj_…) of the project, as delete answered it.',
  ),
  root: z
    .string()
    .optional()
    .describe(
      'With add: the absolute output folder, WSL or Windows form (E:\\… or /mnt/e/…). Frames land under it; left out, the studio makes a folder named after the slug in the place of the workspace. With relocate: the absolute folder that holds the project files now.',
    ),
  name: z.string().optional().describe('With add: the display name (default: the slug).'),
  model: ModelIdSchema.optional().describe('With add: the default model of the project.'),
  ...placeFields('project (its slug)'),
  pin: z.boolean().optional().describe('With order: true ends it in Pinned.'),
  unpin: z.boolean().optional().describe('With order: true ends it among the other projects.'),
  workspace: z
    .string()
    .optional()
    .describe(
      'With add: the workspace by name (default: the first). With move: the workspace to move to (see `workspaces`).',
    ),
});

/** `projects`: `onart project list | show (action `contents`) | add | relocate | move | order | time-order | delete | undelete`. */
export async function runProjects(
  input: z.infer<typeof ProjectsInput>,
  tool: ToolContext,
): Promise<CliOutcome> {
  const action = input.action ?? 'list';
  const refused = checkFields('projects', action, input, PROJECTS_FIELDS);
  if (refused !== undefined) {
    return refused;
  }
  if (action === 'list') {
    return onStudio(tool, projectListCommand);
  }
  if (action === 'contents') {
    return onStudio(tool, (ctx) => projectShowCommand(ctx, input.slug ?? ''));
  }
  if (action === 'order') {
    return onStudio(tool, (ctx) =>
      projectOrderCommand(ctx, input.slug ?? '', {
        ...placeFlags(input),
        pin: input.pin,
        unpin: input.unpin,
      }),
    );
  }
  if (action === 'time_order') {
    return onStudio(tool, (ctx) => projectTimeOrderCommand(ctx, input.slug ?? ''));
  }
  if (action === 'move') {
    return onStudio(tool, (ctx) =>
      projectMoveCommand(ctx, input.slug ?? '', input.workspace ?? ''),
    );
  }
  if (action === 'delete') {
    return onStudio(tool, (ctx) => projectDeleteCommand(ctx, input.slug ?? ''));
  }
  if (action === 'undelete') {
    return onStudio(tool, (ctx) => projectUndeleteCommand(ctx, input.id ?? ''));
  }
  const relative = requireAbsolute('root', input.root);
  if (relative !== undefined) {
    return relative;
  }
  if (action === 'relocate') {
    return onStudio(tool, (ctx) =>
      projectRelocateCommand(ctx, tool.io, input.slug ?? '', input.root ?? ''),
    );
  }
  return onStudio(tool, (ctx) =>
    projectAddCommand(ctx, tool.io, {
      slug: input.slug ?? '',
      root: input.root,
      name: input.name,
      model: input.model,
      workspace: input.workspace,
    }),
  );
}

/** The `projects` tool. */
export const projectsTool = defineTool({
  name: 'projects',
  title: 'Onart projects',
  description:
    'List the studio projects (the user calls them collections; every generate names one), add one, re-point one at the folder that now holds its files, move one to another workspace, place one in his own order, or send one to the trash and bring it back; deleting a workspace’s last project makes an empty default-named project at once (a workspace always holds one). A project is a folder the frames are written under: add one only for a real project of yours, with an absolute root.',
  input: ProjectsInput,
  annotations: {
    title: 'Onart projects',
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  run: runProjects,
});
