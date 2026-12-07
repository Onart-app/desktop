import { Option } from 'commander';

import { readInputText } from './api-input.ts';
import { wantsFull } from './answers.ts';
import { apiCommand, apiListCommand } from './api-command.ts';
import { invalidInput } from './failure.ts';
import { commandReference } from './help-render.ts';
import { document } from './help-notes.ts';
import { authorOption, runOnStudio } from './host.ts';
import { installSkill, readSkill } from './skill-command.ts';
import { procedureReference } from './skill-reference.ts';

import type { CommandHost } from './host.ts';

/** What `onart api` was given beyond the procedure. */
interface ApiOptions {
  readonly input?: string;
  readonly list?: boolean;
}

/** What `onart skill` was given. */
interface SkillOptions {
  readonly reference?: boolean;
  readonly install?: string | true;
}

/** Registers `api` (any procedure of the studio API) and `skill` (the guide, its reference, its install). */
export function registerApi(host: CommandHost): void {
  registerSkill(host);
  const { program, io } = host;
  document(
    authorOption(program.command('api'), 'agent:<name>, the name in the call log')
      .description('call any procedure of the studio API; bare, the groups')
      .argument('[procedure]', 'group.procedure; with --list, a group or one procedure to show')
      .argument('[json]', 'the input as JSON, or @<file>')
      .option('--input <json>', 'the input as JSON or @<file>, as [json]')
      .option('--list', 'print the procedures with their input schemas as JSON')
      .action(
        async (procedure: string | undefined, json: string | undefined, options: ApiOptions) => {
          if (options.list === true) {
            host.done(
              options.input === undefined
                ? apiListCommand(procedure)
                : invalidInput('--list takes no --input'),
            );
            return;
          }
          if (procedure === undefined) {
            host.done(invalidInput('Name a procedure: onart api <group.procedure> [json]'));
            return;
          }
          if (json !== undefined && options.input !== undefined) {
            host.done(invalidInput('Give the input once: as [json] or as --input'));
            return;
          }
          const given = json ?? options.input;
          await runOnStudio(
            host,
            async (ctx) =>
              apiCommand(ctx, io, {
                procedure,
                ...(given !== undefined && {
                  input: await readInputText(given, {
                    cwd: io.cwd,
                    distro: io.env.WSL_DISTRO_NAME,
                  }),
                }),
              }),
            undefined,
            `api.${procedure}`,
          );
        },
      ),
    {
      example: `onart api frames.list '{"projectId":"prj_..."}'`,
      notes: [
        'A path field takes any path form; a file field "@<path>" (sent as an upload).',
        'onart api <group> lists a group; onart api <group.procedure> --help shows its input.',
      ],
    },
  );
}

/** `skill`: the guide as text (works closed), `--reference`, `--install [folder]`. */
function registerSkill(host: CommandHost): void {
  const { program, io } = host;
  document(
    program
      .command('skill')
      .description('the full guide for agents (optional); works with the studio closed')
      .option('--reference', 'print every command and API procedure instead')
      .option('--install [folder]', 'write .claude/skills/onart/SKILL.md (default: here)')
      .addOption(new Option('--author <author>').hideHelp())
      .action(async (options: SkillOptions) => {
        if (options.install !== undefined) {
          host.done(
            await installSkill(
              io,
              options.install === true ? undefined : options.install,
              wantsFull(program),
            ),
          );
          return;
        }
        if (options.reference === true) {
          host.plain(`${commandReference(program)}\n\n${procedureReference()}\n`);
          return;
        }
        const text = await readSkill();
        if (typeof text === 'string') {
          host.plain(text);
        } else {
          host.done(text);
        }
      }),
    { example: 'onart skill --install' },
  );
}
