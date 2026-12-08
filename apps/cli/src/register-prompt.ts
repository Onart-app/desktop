import { collect, runOnStudio, textOptions } from './host.ts';
import { document } from './help-notes.ts';
import {
  presetAddCommand,
  presetDeleteCommand,
  presetListCommand,
  presetRestoreCommand,
} from './library-commands.ts';
import { promptDescribeCommand, promptDetailCommand, promptWriteCommand } from './prompt-write.ts';
import { yesCommand } from './subcommands.ts';

import type { CommandHost } from './host.ts';
import type { Command } from 'commander';
import type { PresetAddFlags, PresetListFlags } from './library-commands.ts';
import type { PromptDetailFlags, PromptWriteFlags } from './prompt-write.ts';

/** Registers `prompt detail`: the helper writes a prompt for each detail area of a mask. */
function registerPromptDetail(host: CommandHost, prompt: Command): void {
  const detail = textOptions(
    prompt
      .command('detail')
      .description('write a prompt for each detail area of a mask')
      .argument('<frm>', 'frame id')
      .option('--mask <image>', 'mask: its GREEN areas (file or ast_ id)'),
    'brief',
    'what the areas should aim at',
    'the brief',
  ).action(async (id: string, flags: PromptDetailFlags) => {
    await runOnStudio(host, (ctx) => promptDetailCommand(ctx, id, flags, host.io));
  });
  document(detail, {
    example: 'onart prompt detail frm_0123456789 --mask cars.png',
    notes: [
      'The helper sees one area’s crop at a time and answers { areas: [{ bounds, positive }] }, one entry per area, in the order a submit reads them; nothing is stored. `onart run --refine <frm> --mask …` writes and sends them by itself.',
      'Without an assistant that sees pictures it fails LLM_UNAVAILABLE or LLM_NO_VISION.',
    ],
  });
}

/** Registers `prompt write | describe | detail` (the helper’s writing) and `preset list | add | delete` (the saved texts). */
export function registerPrompt(host: CommandHost): void {
  const { program, io } = host;
  const prompt = program.command('prompt').description('the helper writes prompts');
  const write = prompt
    .command('write')
    .description('write a prompt from a brief')
    .argument('[brief]', 'what the picture is')
    .option('--file <path>', 'the brief from a file (- is stdin)')
    .option('--model <id>', 'write for this model')
    .option('--image <role=image>', 'a picture the helper sees (role=file or id)', collect)
    .option('--area <mask>', 'the base’s painted area: a mask file or ast_ id')
    .option('--project <slug>', 'its workspace’s texts; needed for a file image');
  write.action(async (brief: string | undefined, flags: PromptWriteFlags) => {
    const readers = { cwd: io.cwd, distro: io.env.WSL_DISTRO_NAME, readStdin: io.readStdin };
    await runOnStudio(host, (ctx) => promptWriteCommand(ctx, { brief, readers, io }, flags));
  });
  document(write, {
    example: 'onart prompt write "a woman in a pink dress" --image base=frm_0123456789',
    notes: [
      '--image <role>=<file or frm_/ast_ id>, repeatable, in the request’s order: base (the picture being changed), start (the one a new picture grows from), input (a further guide), reference, style; a value with no role is a reference. A file needs --project, which imports it as an asset. A base uses the Area text; --area outlines its area in red.',
      'The helper sees as many pictures as its context holds, in that order; the answer’s pictures says how many it saw; blind is true when it cannot see. Settings → Prompts (prompts.*Pictures) switches them off.',
    ],
  });
  prompt
    .command('describe')
    .description('write the prompt that would make a frame')
    .argument('<frm>', 'frame id')
    .action(async (id: string) => {
      await runOnStudio(host, (ctx) => promptDescribeCommand(ctx, id));
    });
  registerPromptDetail(host, prompt);

  const preset = program.command('preset').description('saved prompts, negatives and styles');
  preset
    .command('list')
    .description('list the saved texts')
    .option('--kind <k>', 'prompt, negative or style')
    .option('--project <slug>', 'this project’s own first')
    .action(async (flags: PresetListFlags) => {
      await runOnStudio(host, (ctx) => presetListCommand(ctx, flags));
    });
  preset
    .command('add')
    .description('save a text')
    .argument('<text>', 'the text')
    .option('--kind <k>', 'prompt, negative or style')
    .option('--name <name>', 'its name (default: its first words)')
    .option('--project <slug>', 'for this project only')
    .action(async (text: string, flags: PresetAddFlags) => {
      await runOnStudio(host, (ctx) => presetAddCommand(ctx, text, flags));
    });
  preset
    .command('restore')
    .description(
      'write the seven built-in negatives back as shipped (a deleted one is made again, an edited one reset)',
    )
    .action(async () => {
      await runOnStudio(host, (ctx) => presetRestoreCommand(ctx));
    });
  yesCommand(host, preset, {
    name: 'delete',
    description: 'delete a saved text',
    argument: ['<id>', 'pre_… (`onart preset list`)'],
    run: presetDeleteCommand,
  });
}
