import { document } from './help-notes.ts';
import { collect, finiteNumber, runOnStudio, wholeNumber } from './host.ts';
import {
  profileCopyCommand,
  profileListCommand,
  profileRenameCommand,
  profileSetCommand,
} from './profile-commands.ts';
import { paramsOfSpecs } from './run-input.ts';

import type { CommandHost } from './host.ts';
import type { StudioContext } from './studio-call.ts';
import type { ProfileSetOptions } from './profile-commands.ts';

const MODEL_HELP = "the model (default: the studio's default)";

/** The commands of the menu that take only the model (and a profile's name, but `list`). */
const MENU_VERBS = [
  {
    name: 'list',
    description: 'the model’s profiles, built-in then own',
    argument: undefined,
    notes: ['Answers { model, profiles: [{ key, name, own, values }] }.'],
    run: (ctx: StudioContext, _name: string, options: { model?: string }) =>
      profileListCommand(ctx, options),
  },
  {
    name: 'copy',
    description: 'save a profile as a new own profile',
    argument: 'the profile (onart profile list)',
    notes: [
      'Named after the original with the studio’s copy suffix (then numbered); applied nowhere. Answers the new profile.',
    ],
    run: (ctx: StudioContext, name: string, options: { model?: string }) =>
      profileCopyCommand(ctx, name, options),
  },
] as const;

/** Registers `onart profile list | copy | set | rename`: the user's profile menu for agents (deleting a profile is theirs). */
export function registerProfile(host: CommandHost): void {
  const profile = host.program
    .command('profile')
    .description('quality profiles of a model; run --profile <name> uses one');
  for (const verb of MENU_VERBS) {
    const command = profile.command(verb.name).description(verb.description);
    if (verb.argument !== undefined) {
      command.argument('<name>', verb.argument);
    }
    command.option('--model <id>', MODEL_HELP).action(async (...given: unknown[]) => {
      const name = typeof given[0] === 'string' ? given[0] : '';
      await runOnStudio(host, (ctx) => verb.run(ctx, name, command.opts<{ model?: string }>()));
    });
    document(command, { notes: verb.notes });
  }
  document(
    profile
      .command('set')
      .description('change values of an own profile')
      .argument('<name>', 'the own profile')
      .option('--model <id>', MODEL_HELP)
      .option('--size <n>', 'the long side in px', wholeNumber(1))
      .option('--steps <n>', 'steps', wholeNumber(1))
      .option('--cfg <x>', 'cfg without a negative prompt', finiteNumber)
      .option('--cfg-negative <x>', 'cfg with a negative prompt', finiteNumber)
      .option('--sampler <name>', 'a sampler the model lists')
      .option('--scheduler <name>', 'a scheduler the model lists')
      .option('--param <name=value>', 'a model knob; repeatable', collect)
      .action(
        async (
          name: string,
          {
            param,
            ...options
          }: Omit<ProfileSetOptions, 'params'> & { model?: string; param?: string[] },
        ) => {
          await runOnStudio(host, (ctx) =>
            profileSetCommand(ctx, name, { ...options, params: paramsOfSpecs(param) }),
          );
        },
      ),
    {
      example: 'onart profile set Fast --steps 8',
      notes: ['A built-in profile is refused: copy it first. A value left out stays.'],
    },
  );
  profile
    .command('rename')
    .description('give an own profile a new name')
    .argument('<name>', 'the own profile')
    .argument('<new>', 'its new name, at most 24 characters')
    .option('--model <id>', MODEL_HELP)
    .action(async (name: string, to: string, options: { model?: string }) => {
      await runOnStudio(host, (ctx) => profileRenameCommand(ctx, name, to, options));
    });
}
