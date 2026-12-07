import { WORKSPACE_COLORS, WORKSPACE_ICONS } from '@onart/contracts';

import { document } from './help-notes.ts';
import { runOnStudio } from './host.ts';
import { workspaceOrderCommand } from './order-commands.ts';
import { withPlace } from './register-place.ts';
import {
  LOOK_DEFAULT,
  projectMoveCommand,
  workspaceAddCommand,
  workspaceListCommand,
  workspaceLookCommand,
  workspacePlaceCommand,
  workspaceShowCommand,
} from './workspace-commands.ts';

import type { CommandHost } from './host.ts';
import type { OrderPlaceFlags } from './order-commands.ts';
import type { Command } from 'commander';

/** Registers `onart workspace order`: the workspace's place in the menu's order. */
function registerWorkspaceOrder(host: CommandHost, workspace: Command): void {
  document(
    withPlace(
      workspace.command('order').description("place a workspace in the user's order of the menu"),
      'workspace (its name)',
    )
      .argument('<name>', 'the workspace')
      .action(async (name: string, flags: OrderPlaceFlags) => {
        await runOnStudio(host, (ctx) => workspaceOrderCommand(ctx, name, flags));
      }),
    {
      example: 'onart workspace order Work --first',
      notes: [
        "It changes the user's own order of the workspace menu, so tell them. Exactly one of --first, --last, --before, --after.",
      ],
    },
  );
}

/** Registers `project move` on the `project` command and the `workspace` commands. */
export function registerWorkspaces(host: CommandHost, project: Command): void {
  const { io } = host;
  project
    .command('move')
    .description('move a project to another workspace (its folder stays)')
    .argument('<slug>', 'the project')
    .requiredOption('--workspace <name>', 'the workspace to move it to')
    .action(async (slug: string, options: { workspace: string }) => {
      await runOnStudio(host, (ctx) => projectMoveCommand(ctx, slug, options.workspace));
    });

  const workspace = host.program
    .command('workspace')
    .description('workspaces: groups of projects; one always holds a project');
  workspace
    .command('list')
    .description('every workspace')
    .action(async () => {
      await runOnStudio(host, workspaceListCommand);
    });
  document(
    workspace
      .command('add')
      .description('add a workspace')
      .argument('<name>', 'its name (unique, any letter case)')
      .action(async (name: string) => {
        await runOnStudio(host, (ctx) => workspaceAddCommand(ctx, name));
      }),
    {
      notes: [
        'It starts with one empty default-named project; project add --workspace puts more in it.',
      ],
    },
  );
  registerWorkspaceOrder(host, workspace);
  workspace
    .command('show')
    .description('what a workspace holds, counted now')
    .argument('<name>', 'the workspace')
    .action(async (name: string) => {
      await runOnStudio(host, (ctx) => workspaceShowCommand(ctx, name));
    });
  document(
    workspace
      .command('look')
      .description("set a workspace's icon and colour")
      .argument('<name>', 'the workspace')
      .option('--icon <name>', 'an icon, material:<name>, or default')
      .option('--color <name>', 'a colour, or default')
      .action(async (name: string, options: { icon?: string; color?: string }) => {
        await runOnStudio(host, (ctx) => workspaceLookCommand(ctx, name, options));
      }),
    {
      notes: [
        `A field left out stays; ${LOOK_DEFAULT} puts it back.`,
        'The studio names the valid icons and colours when one is refused.',
        `Icons: ${WORKSPACE_ICONS.join(', ')}; any Material Symbols icon as material:<name> (api looks.materialIcons lists them).`,
        `Colours: ${WORKSPACE_COLORS.join(', ')}.`,
      ],
    },
  );
  document(
    workspace
      .command('place')
      .description("set where a workspace's new projects are made")
      .argument('<name>', 'the workspace')
      .argument('[folder]', 'the folder, any path form')
      .option('--default', 'go back to the default place')
      .action(async (name: string, folder: string | undefined, options: { default?: boolean }) => {
        await runOnStudio(host, (ctx) =>
          workspacePlaceCommand(ctx, io, name, { folder, default: options.default }),
        );
      }),
    {
      notes: [
        'Existing projects stay where they are. Not a model folder, not inside a project; a file is refused.',
        'A folder that does not exist yet is made when the first frame is written there.',
      ],
    },
  );
}
