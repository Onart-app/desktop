import { resolvePathArg } from '@onart/contracts';

import { launcherCommand } from './commands.ts';
import { invalidInput } from './failure.ts';
import { dataDirOf } from './logs-command.ts';

import type { CliEnvironment } from './environment.ts';
import type { RunLauncher } from './launcher-process.ts';
import type { CliOutcome } from './studio-call.ts';

/** What `onart report` was given. */
export interface ReportOptions {
  /** The folder the file goes to; the PC's Downloads when absent. */
  readonly out?: string | undefined;
  /** The data folder whose logs and database are read. */
  readonly dataDir?: string | undefined;
}

/**
 * `onart report [--out <folder>] [--data-dir <folder>]`: writes the support report (the app's logs with every key blanked and the
 * assistant's prompt lines withheld, the versions, the hardware, the last days' jobs and errors) as one zip, and answers its path
 * and what it holds as one JSON object. The launcher gathers it from the data folder's files, so it works with the studio closed.
 */
export async function reportCommand(
  io: CliEnvironment,
  options: ReportOptions,
  run: RunLauncher,
): Promise<CliOutcome> {
  let out: string | undefined;
  let dataDir: string | undefined;
  try {
    out =
      options.out === undefined
        ? undefined
        : resolvePathArg(options.out, { cwd: io.cwd, distro: io.env.WSL_DISTRO_NAME }).win;
    dataDir = dataDirOf(io, options.dataDir);
  } catch (error) {
    return invalidInput(error instanceof Error ? error.message : String(error));
  }
  if (dataDir === undefined && (io.env.ONART_URL ?? '').trim() !== '') {
    return invalidInput(
      'The data folder of the studio is not known (ONART_URL names a studio): pass --data-dir <folder>',
    );
  }
  return launcherCommand(
    [
      'report',
      ...(out === undefined ? [] : ['--out', out]),
      ...(dataDir === undefined ? [] : ['--data-dir', dataDir]),
    ],
    run,
  );
}
