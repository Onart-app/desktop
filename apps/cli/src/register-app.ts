import { wantsFull } from './answers.ts';
import { invalidInput } from './failure.ts';
import { showsGlobal } from './help-render.ts';
import { runOnStudio, wholeNumber, yesOption } from './host.ts';
import { logsCommand, logSourcesCommand, LOG_SOURCES } from './logs-command.ts';
import { runLauncher } from './launcher-process.ts';
import { llmRestartCommand } from './manage-commands.ts';
import { reportCommand } from './report-command.ts';
import { targetOptions } from './register-studio.ts';
import { restartBackCommand, restartEngineCommand, RESTART_TARGETS } from './restart-command.ts';
import { resolveStatusTarget } from './studio-target.ts';
import { restartFrontCommand } from './window-commands.ts';

import type { CommandHost } from './host.ts';
import type { ReportOptions } from './report-command.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { TargetOptions } from './studio-target.ts';

/** What `restart` runs on the studio for the parts other than `back` (which is the launcher's). */
const RESTARTERS: Readonly<
  Record<
    Exclude<(typeof RESTART_TARGETS)[number], 'back'>,
    (ctx: StudioContext) => Promise<CliOutcome>
  >
> = { engine: restartEngineCommand, llm: llmRestartCommand, front: restartFrontCommand };

type RestartTarget = (typeof RESTART_TARGETS)[number];

/** What `onart logs <source>` was given. */
interface LogsOptions {
  errors?: boolean;
  tail?: number;
  since?: string;
  grep?: string;
  full?: boolean;
  dataDir?: string;
}

/**
 * Registers what runs the app itself: the global `--yes` (the user's word for an act with no way back), `restart` of the backend,
 * the engine or the helper, `logs` and `report`.
 */
export function registerApp(host: CommandHost): void {
  const { program, io } = host;
  yesOption(program);

  targetOptions(
    program
      .command('restart')
      .description('restart back (the studio), engine or llm; default back')
      .argument('[part]', RESTART_TARGETS.join(' | ')),
  ).action(async (part: string | undefined, options: TargetOptions) => {
    const what = part ?? 'back';
    if (!RESTART_TARGETS.some((target) => target === what)) {
      host.done(invalidInput(`"${what}" is not a part: ${RESTART_TARGETS.join(', ')}`, { part }));
      return;
    }
    if (what === 'back') {
      const { timeout } = program.opts<{ timeout: number }>();
      host.done(await restartBackCommand(io, timeout, options, host.identity?.()));
      return;
    }
    const target = resolveStatusTarget(io, options);
    if ('error' in target) {
      host.done(target);
      return;
    }
    await runOnStudio(host, RESTARTERS[what as Exclude<RestartTarget, 'back'>], target);
  });

  showsGlobal(
    program
      .command('logs')
      .description('read a log; none named lists them. Works with the studio closed')
      .argument('[source]', LOG_SOURCES.join(' | '))
      .option('--errors', 'only warnings and errors')
      .option('--tail <n>', 'the last n lines (default 30)', wholeNumber(1))
      .option('--since <age>', 'only lines newer than 30s, 10m, 2h or 1d')
      .option('--grep <text>', 'only lines matching text')
      .option('--data-dir <dir>', 'the data folder of the studio to read'),
    '--full',
  ).action(async (source: string | undefined, options: LogsOptions) => {
    try {
      host.done(
        source === undefined
          ? await logSourcesCommand(io, options.dataDir)
          : await logsCommand(io, { source, ...options, full: wantsFull(program) }),
      );
    } catch (error) {
      host.done(invalidInput(error instanceof Error ? error.message : String(error)));
    }
  });

  program
    .command('report')
    .description('write the support report: logs, versions, hardware, recent jobs. Works closed')
    .option('--out <folder>', 'the folder the file goes to (default: Downloads)')
    .option('--data-dir <dir>', 'the data folder of the studio to read')
    .action(async (options: ReportOptions) => {
      host.done(await reportCommand(io, options, io.launcher ?? runLauncher));
    });
}
