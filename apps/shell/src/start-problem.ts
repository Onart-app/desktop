/**
 * Why the studio could not be brought up, and how the launcher's answer is read into
 * one of these. Pure: the log is read through a callback, nothing here touches the disk.
 */
import { ErrorPayloadSchema, LaunchFailureDetailsSchema } from '@onart/contracts/light';

import type { CloseRefusal, LauncherRun } from './ports.ts';
import type { LaunchFailureDetails } from '@onart/contracts';

/**
 * How long the shell lets one `up` run: the launcher's worst case is a 60 s wait for the start
 * lock plus a 60 s wait for `/health`, and the PowerShell calls around them (~10 s).
 */
export const LAUNCH_TIMEOUT_MS = 130_000;

/** The seconds the user is told the launcher's own start bound was. */
const START_BOUND_SECONDS = 60;

/** A reason the studio is not up. The error window shows one of these. */
export type StartProblem =
  /** Another program holds the port; `pid` and `exePath` come from the launcher's answer when it knew them. */
  | {
      readonly kind: 'port-held';
      readonly port: number;
      readonly pid: number | undefined;
      readonly exePath: string | undefined;
    }
  /** The port answers HTTP, but not as Onart. */
  | { readonly kind: 'port-answers'; readonly port: number; readonly status: number | undefined }
  /** The database holds migrations this build does not know. */
  | { readonly kind: 'database-newer'; readonly logTail: string }
  /** The first start after an update could not migrate the database; the copies taken before the update were put back. */
  | { readonly kind: 'migration-failed'; readonly logTail: string }
  /**
   * The server did not answer `/health` in time. `stopped`: the launcher ended it (its own
   * bound); false for the shell's backstop, where the launcher was ended and the server may still start.
   */
  | {
      readonly kind: 'timeout';
      readonly seconds: number;
      readonly stopped: boolean;
      readonly logTail: string;
    }
  /** Another launcher is starting the studio, or a recorded server runs but does not answer; nothing was stopped. */
  | { readonly kind: 'busy'; readonly logTail: string }
  /**
   * The studio on the port serves another data folder: the other copy of Onart (stable and dev) is running. `refusal` is why the
   * last ask to close it was refused, once one was.
   */
  | { readonly kind: 'other-copy'; readonly port: number; readonly refusal?: CloseRefusal }
  /** The server answers, but it is another build than this shell. */
  | { readonly kind: 'build-mismatch'; readonly server: string; readonly shell: string }
  /** Anything else: the launcher's one line and the end of the log. */
  | { readonly kind: 'failed'; readonly message: string; readonly logTail: string };

/** The launcher's verdict on an `up`. */
export type LaunchVerdict =
  { readonly kind: 'started' } | { readonly kind: 'problem'; readonly problem: StartProblem };

/** The last non-empty line of `text`, or undefined. */
const lastLine = (text: string): string | undefined =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .findLast((line) => line !== '');

/** `value` parsed as JSON; undefined when it is not. */
const parseJson = (value: string | undefined): unknown => {
  if (value === undefined) return undefined;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
};

/** Whether `value` is a launcher success: `{ state: 'running', pid }`. */
const isRunning = (value: unknown): boolean => {
  const { state, pid } = (value ?? {}) as { state?: unknown; pid?: unknown };
  return state === 'running' && typeof pid === 'number';
};

/**
 * The port a successful `up` reports (`port` in its JSON). It differs from the configured one when
 * a server started before the user changed `network.port` still runs on the old port.
 */
export const launchedPort = (run: LauncherRun): number | undefined => {
  const { port } = (parseJson(lastLine(run.stdout)) ?? {}) as { port?: unknown };
  return typeof port === 'number' && Number.isInteger(port) ? port : undefined;
};

/** The one line for a launcher that printed no readable answer: its own stderr line, else its exit code. */
const noAnswer = (run: LauncherRun): string =>
  lastLine(run.stderr) ??
  `The launcher ended with exit code ${String(run.exitCode)} and printed nothing readable`;

/** What the launcher said and where to look: the pieces {@link fromDetails} builds a problem from. */
interface DetailsInput {
  readonly found: LaunchFailureDetails;
  readonly port: number;
  readonly message: string;
  readonly readTail: () => Promise<string>;
}

/** One builder per launcher reason. */
const FROM_REASON: Record<
  LaunchFailureDetails['reason'],
  (input: DetailsInput) => Promise<StartProblem>
> = {
  'port-held': ({ found, port }) =>
    Promise.resolve({
      kind: 'port-held',
      port: found.port ?? port,
      pid: found.pid,
      exePath: found.exePath ?? undefined,
    }),
  'port-answers': ({ found, port }) =>
    Promise.resolve({ kind: 'port-answers', port: found.port ?? port, status: found.status }),
  'database-newer': async ({ readTail }) => ({ kind: 'database-newer', logTail: await readTail() }),
  'migration-failed': async ({ readTail }) => ({
    kind: 'migration-failed',
    logTail: await readTail(),
  }),
  timeout: async ({ readTail }) => ({
    kind: 'timeout',
    seconds: START_BOUND_SECONDS,
    stopped: true,
    logTail: await readTail(),
  }),
  busy: async ({ readTail }) => ({ kind: 'busy', logTail: await readTail() }),
  'other-copy': ({ found, port }) =>
    Promise.resolve({ kind: 'other-copy', port: found.port ?? port }),
  exited: async ({ message, readTail }) => ({ kind: 'failed', message, logTail: await readTail() }),
};

/** The problem a launcher error with known `details` stands for. */
const fromDetails = (input: DetailsInput): Promise<StartProblem> =>
  FROM_REASON[input.found.reason](input);

/**
 * Reads what `studio up` printed and how it ended. A timed-out run is the shell's own backstop (the
 * launcher normally reports first: `reason: "timeout"` after a server it ended, `busy` when it ended nothing). An error object keeps its
 * `details.reason` (contracts `LaunchFailureDetails`); anything unreadable becomes `failed`. `readTail`
 * is asked only for the problems that show the log.
 */
export const classifyLaunch = async (
  run: LauncherRun,
  port: number,
  readTail: () => Promise<string>,
): Promise<LaunchVerdict> => {
  const problem = (value: StartProblem): LaunchVerdict => ({ kind: 'problem', problem: value });
  if (run.timedOut) {
    return problem({
      kind: 'timeout',
      seconds: LAUNCH_TIMEOUT_MS / 1000,
      stopped: false,
      logTail: await readTail(),
    });
  }
  const printed = parseJson(lastLine(run.stdout));
  if (run.exitCode === 0 && isRunning(printed)) return { kind: 'started' };

  const error = ErrorPayloadSchema.safeParse(
    typeof printed === 'object' && printed !== null && 'error' in printed
      ? printed.error
      : undefined,
  );
  if (!error.success) {
    return problem({
      kind: 'failed',
      message: noAnswer(run),
      logTail: await readTail(),
    });
  }
  const details = LaunchFailureDetailsSchema.safeParse(error.data.details);
  return problem(
    details.success
      ? await fromDetails({ found: details.data, port, message: error.data.message, readTail })
      : { kind: 'failed', message: error.data.message, logTail: await readTail() },
  );
};
