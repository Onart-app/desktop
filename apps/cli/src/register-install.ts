import { catalogPageOptions, runOnStudio, wholeNumber } from './host.ts';
import {
  DOWNLOAD_WAIT_SECONDS,
  llmHubCommand,
  llmInstallCommand,
  llmRemoveCommand,
  llmUseCommand,
  lorasInstallCommand,
  lorasRemoveCommand,
  modelsInstallCommand,
  modelsRemoveCommand,
  modelsStopCommand,
} from './install-commands.ts';
import { commandNamed, yesCommand } from './subcommands.ts';
import { waitSettings } from './wait.ts';

import type { CommandHost } from './host.ts';
import type { LlmHubFlags, LorasInstallFlags, ModelsInstallFlags } from './install-commands.ts';
import type { WaitSettings } from './wait.ts';
import type { Command } from 'commander';

/** What a following install was given besides its own options. */
interface Following {
  readonly wait?: boolean;
  readonly waitTimeout?: number;
}

/** `--wait` and `--wait-timeout` of an install: the files are followed until they are here. */
const followOptions = (command: Command): Command =>
  command
    .option('--wait', 'follow the download to its end')
    .option('--wait-timeout <s>', 'give up after s seconds (exit 3)', wholeNumber(1));

/** The settings of a following install; none without `--wait`. */
const settingsOf = (host: CommandHost, flags: Following): WaitSettings | undefined =>
  flags.wait === true
    ? waitSettings(flags.waitTimeout ?? DOWNLOAD_WAIT_SECONDS, host.io)
    : undefined;

/** `models install | remove | stop`. */
function registerModelFiles(host: CommandHost): void {
  const models = commandNamed(host.program, 'models', 'the models');
  followOptions(
    models
      .command('install')
      .description('download a model’s files')
      .argument('<id>', 'a model id (`onart models --catalog`)')
      .option('--variant <v>', 'one variant of its files'),
  ).action(async (id: string, flags: ModelsInstallFlags & Following) => {
    await runOnStudio(host, (ctx) => modelsInstallCommand(ctx, id, flags, settingsOf(host, flags)));
  });
  yesCommand(host, models, {
    name: 'remove',
    description: 'delete a model’s downloaded files',
    argument: ['<id>', 'a model id'],
    run: modelsRemoveCommand,
  });
  models
    .command('stop')
    .description('stop a model’s downloads')
    .argument('<id>', 'a model id')
    .action(async (id: string) => {
      await runOnStudio(host, (ctx) => modelsStopCommand(ctx, id));
    });
}

/** `loras install | remove`. */
function registerLoraFiles(host: CommandHost): void {
  const loras = commandNamed(host.program, 'loras', 'the LoRAs');
  followOptions(
    loras
      .command('install')
      .description('download a LoRA from Hugging Face or Civitai')
      .argument('<repo>', 'owner/name (`onart loras hub`), Civitai: civitai/<id>')
      .argument('[file]', 'the file in the repo')
      .option('--model <id>', 'the model it is for'),
  ).action(async (repo: string, file: string | undefined, flags: LorasInstallFlags & Following) => {
    await runOnStudio(host, (ctx) =>
      lorasInstallCommand(ctx, { repo, file }, flags, settingsOf(host, flags)),
    );
  });
  yesCommand(host, loras, {
    name: 'remove',
    description: 'delete a downloaded LoRA',
    argument: ['<name>', 'its name (`onart loras`)'],
    run: lorasRemoveCommand,
  });
}

/** `llm hub | install | remove | use`: the helper’s GGUF models. */
function registerLlmFiles(host: CommandHost): void {
  const llm = commandNamed(host.program, 'llm', 'the helper’s LLM');
  catalogPageOptions(
    llm
      .command('hub')
      .description('GGUF models to download, with their fit')
      .option('--search <text>', 'search all of Hugging Face'),
  ).action(async (flags: LlmHubFlags) => {
    await runOnStudio(host, (ctx) => llmHubCommand(ctx, flags));
  });
  followOptions(
    llm
      .command('install')
      .description('download a GGUF model for the helper')
      .argument('<repo>', 'owner/name (`onart llm hub`)')
      .argument('[quant]', 'a quant (default: the recommended)'),
  ).action(async (repo: string, quant: string | undefined, flags: Following) => {
    await runOnStudio(host, (ctx) =>
      llmInstallCommand(ctx, { repo, quant }, settingsOf(host, flags)),
    );
  });
  yesCommand(host, llm, {
    name: 'remove',
    description: 'delete a downloaded GGUF quant (a choice on it moves to a quant left)',
    argument: ['<id>', 'its id (`onart llm`)'],
    run: llmRemoveCommand,
  });
  llm
    .command('use')
    .description('make an installed GGUF the helper’s model')
    .argument('<id>', 'its id')
    .action(async (id: string) => {
      await runOnStudio(host, (ctx) => llmUseCommand(ctx, id));
    });
}

/** Registers the plain commands that install and remove models, LoRAs and the helper’s GGUF models, and `memory --all`. */
export function registerInstall(host: CommandHost): void {
  registerModelFiles(host);
  registerLoraFiles(host);
  registerLlmFiles(host);
  commandNamed(host.program, 'memory', 'the models in memory').option(
    '--all',
    'also the parts not in memory',
  );
}
