/**
 * The tray's «Звіт для підтримки»: the launcher's `report` gathers the support report from the data folder the shell opened (the
 * studio up or not), writes it to Downloads, and the shell shows the file in Explorer. A failure is a question in the app's own
 * window, as every notice of the shell: its reason, «Спробувати знову» or «Закрити».
 */
import { isRecord } from '@onart/contracts/light';

import { errorText } from './shell-log.ts';
import { words } from './speech.ts';

import type { LauncherRun, ShellPorts } from './ports.ts';
import type { Question } from './window-owner.ts';

/** The most a report may take: one read of the hardware, llama.cpp's `--version` and at most 64 MiB written. */
const REPORT_TIMEOUT_MS = 120_000;

/** Why a report failed, as the tray words it. */
type ReportFailure = 'room' | 'read' | 'write' | 'slow';

/** The launcher's last line as an object; an empty one for a launcher that printed no JSON (it wrote no report). */
const answerOf = (stdout: string): Record<string, unknown> => {
  try {
    const parsed: unknown = JSON.parse(stdout.trim().split('\n').at(-1) ?? '');
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

/** The gatherer's reasons, as the tray words them; any other is a file that could not be written. */
const FAILURES: Readonly<Record<string, ReportFailure>> = { 'low-disk': 'room', read: 'read' };

/** Why a report the launcher answered was not written, from its error's `details.reason`. */
const failureOf = (answer: Record<string, unknown>): ReportFailure => {
  const details = isRecord(answer.error) ? answer.error.details : undefined;
  const reason = isRecord(details) ? details.reason : undefined;
  return (typeof reason === 'string' ? FAILURES[reason] : undefined) ?? 'write';
};

/** The written file's path, or why there is none, from the launcher's run. */
const outcomeOf = (run: LauncherRun | undefined): { file: string } | { failure: ReportFailure } => {
  if (run === undefined) return { failure: 'write' };
  if (run.timedOut) return { failure: 'slow' };
  const answer = answerOf(run.stdout);
  const file = isRecord(answer.file) ? answer.file.win : undefined;
  return run.exitCode === 0 && typeof file === 'string' ? { file } : { failure: failureOf(answer) };
};

/**
 * Writes the support report of `dataDir` into Downloads and shows it in Explorer. A failure asks in the window (`ask`) with its
 * reason; «Спробувати знову» writes it again.
 */
export const supportReport = async (
  ports: Pick<ShellPorts, 'launcher' | 'app' | 'log'>,
  dataDir: string,
  ask: (question: Question) => Promise<boolean>,
): Promise<void> => {
  const run = await ports.launcher
    .run('report', ['--data-dir', dataDir], REPORT_TIMEOUT_MS)
    .catch((error: unknown) => {
      ports.log.warn('support-report-launch-failed', { reason: errorText(error) });
      return undefined;
    });
  const outcome = outcomeOf(run);
  if ('file' in outcome) {
    ports.app.showItemInFolder(outcome.file);
    return;
  }
  ports.log.warn('support-report-failed', { failure: outcome.failure, note: run?.stderr ?? '' });
  const text = words().tray;
  const again = await ask({
    message: text.reportFailed[outcome.failure],
    confirmLabel: text.reportRetry,
    cancelLabel: text.reportClose,
  });
  if (again) await supportReport(ports, dataDir, ask);
};
