import { document } from './help-notes.ts';
import {
  helpersCancelCommand,
  helpersCommand,
  helpersDownloadCommand,
} from './helpers-commands.ts';
import { catalogPageOptions, runOnStudio, wholeNumber } from './host.ts';
import { waitSettings } from './wait.ts';

import type { CommandHost } from './host.ts';
import type { HelpersFlags } from './helpers-commands.ts';

/** How long `--wait` follows a helper download when `--wait-timeout` is not given. */
const HELPER_WAIT_SECONDS = 1800;

/** `onart helpers [filters]`, `helpers download <id>` and `helpers cancel [id]`: the small models beside the generators. */
export function registerHelpers(host: CommandHost): void {
  const helpers = catalogPageOptions(
    host.program
      .command('helpers')
      .description(
        'upscalers, restorers, cut-out models, preview decoders: what is here and what can be downloaded',
      )
      .option('--kind <kind>', 'upscaler, restorer, cutout or preview-decoder')
      .option('--for <model>', 'only the preview decoders that fit this installed model')
      .option('--narrow <text>', 'name, author or file holds this text')
      .option('--sort <order>', 'recommended (default), name, new or size'),
  ).action(async (flags: HelpersFlags) => {
    await runOnStudio(host, (ctx) => helpersCommand(ctx, flags));
  });
  document(helpers, {
    example: 'onart helpers --kind upscaler --installed',
    notes: [
      'Answers { fetch, items, total, next, hidden }. A row with reason cannot be installed or run.',
      'The user picks the model of each kind in the settings; an agent names a row by its id.',
      'A preview decoder row says the installed models it fits (fits, model ids) or its family; --for <model> keeps the decoders that fit one.',
    ],
  });
  helpers
    .command('download')
    .description('download a helper model’s file')
    .argument('<id>', 'a row id from `onart helpers`')
    .option('--wait', 'follow the download to its end')
    .option('--wait-timeout <s>', 'give up after s seconds (exit 3)', wholeNumber(1))
    .action(async (id: string, flags: { wait?: boolean; waitTimeout?: number }) => {
      const settings =
        flags.wait === true
          ? waitSettings(flags.waitTimeout ?? HELPER_WAIT_SECONDS, host.io)
          : undefined;
      await runOnStudio(host, (ctx) => helpersDownloadCommand(ctx, id, settings));
    });
  helpers
    .command('cancel')
    .description('stop a helper download (every one without an id)')
    .argument('[id]', 'a row id')
    .action(async (id: string | undefined) => {
      await runOnStudio(host, (ctx) => helpersCancelCommand(ctx, id));
    });
}
