import {
  AgentReportInputSchema,
  CLI_ERROR_CODES,
  ERROR_CODES,
  EXIT_CODES,
  PAUSED_REASON,
  QueueStatusSchema,
} from '@onart/contracts';

import {
  answeredByStudio,
  CliAbort,
  failureFromCall,
  failureFromChange,
  invalidInput,
  unexpectedShape,
} from './failure.ts';
import { DEFAULT_AUTHOR } from './run-input.ts';
import { createStudioClient, locateStudio } from './studio-client.ts';

import type { CallIdentity } from './call-identity.ts';
import type { CliEnvironment } from './environment.ts';
import type { CliFailure } from './failure.ts';
import type { StudioTarget } from './studio-target.ts';
import type { StudioClient } from './studio-client.ts';
import type { Job } from '@onart/contracts';

/** What a command that talks to the studio works with. */
export interface StudioContext {
  readonly url: string;
  /** The bound of one studio call (`--timeout`). */
  readonly timeoutMs: number;
  readonly client: StudioClient;
  /** The author a command signs its act with when `--author` is not given: the MCP client's under MCP, `agent:cli` under the CLI. */
  readonly author: string;
  /** One human line on stderr. */
  readonly log: (line: string) => void;
  /** Ends the command's studio calls and waits at once when aborted (`onart mcp`: the call's cancellation); unset for `onart`. */
  readonly signal?: AbortSignal;
  /** Called on every poll of a waiting turn with the turn id and its jobs (`onart mcp`'s progress); unset for `onart`. */
  readonly onJobs?: (turnId: string, jobs: readonly Job[]) => void;
}

/** What `withStudio` can be told besides the command; every default is `onart`'s behaviour. */
export interface StudioOptions {
  /** Where to look for the studio (`--port`, `--data-dir`). */
  readonly target?: StudioTarget;
  /** The context's default author (`StudioContext.author`); default the environment's, else `agent:cli`. */
  readonly author?: string;
  /** The `CLIENT_HEADER` value; default `cli`. */
  readonly client?: string;
  /** The agent and call headers every request of this run carries; none: the studio logs by the client name. */
  readonly identity?: CallIdentity;
  /** The user's word for an act with no way back (`--yes`): every request carries `CONFIRMED_HEADER`. */
  readonly confirmed?: boolean;
  /** See `StudioContext.signal`. */
  readonly signal?: AbortSignal;
  /** One human line; default stderr of the environment. */
  readonly log?: (line: string) => void;
  /** See `StudioContext.onJobs`. */
  readonly onJobs?: StudioContext['onJobs'];
}

/** What a command ends with when it worked: the JSON object for stdout and one stderr line. */
export interface CliSuccess<T> {
  readonly exitCode: typeof EXIT_CODES.ok;
  readonly result: T;
  readonly note: string;
  /** A picture the command made (the contact sheet's PNG): never printed; the MCP door shows it as an image block. */
  readonly image?: Uint8Array;
}

/** What a command ends with: success or a failure; `program.ts` prints either. */
export type CliOutcome<T = object> = CliSuccess<T> | CliFailure;

/** The part of a Zod schema `ask` uses, so the CLI needs no direct `zod` dependency. */
interface Schema<T> {
  safeParse(
    value: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: readonly unknown[] } };
}

/** How long one studio call may take before `onart` (and `onart mcp`) reports the studio unreachable, when `--timeout` is not given. */
export const DEFAULT_TIMEOUT_MS = 3000;
/** The least bound of a call that changes the studio: its server may be busy (hashing LoRAs, importing). */
export const CHANGE_TIMEOUT_MS = 60_000;
/**
 * The least bound of a call a `--wait` makes while it follows work: the studio is busy with that very work (a helper's start
 * holds its event loop for seconds), so a late answer is not a lost one. A studio that is gone refuses at once and never waits here.
 */
const POLL_TIMEOUT_MS = 10_000;

type Call = (client: StudioClient, options: { signal: AbortSignal }) => Promise<unknown>;

/** How many calls each command run has made: a command that made none has no row in the studio's call log to correct. */
const asked = new WeakMap<StudioContext, number>();
const noteAsked = (ctx: StudioContext): void => {
  asked.set(ctx, (asked.get(ctx) ?? 0) + 1);
};
const madeCalls = (ctx: StudioContext): boolean => (asked.get(ctx) ?? 0) > 0;

/** A signal that fires after `bound` ms or when the caller's `signal` does. */
const boundSignal = (signal: AbortSignal | undefined, bound: number): AbortSignal =>
  signal === undefined
    ? AbortSignal.timeout(bound)
    : AbortSignal.any([AbortSignal.timeout(bound), signal]);

/** Runs `call` under `bound` ms, turns a failure into a `CliAbort` and checks the answer. */
async function bounded<T>(
  ctx: StudioContext,
  procedure: string,
  schema: Schema<T>,
  call: { run: Call; bound: number; change: boolean },
): Promise<T> {
  let answer: unknown;
  noteAsked(ctx);
  try {
    answer = await call.run(ctx.client, { signal: boundSignal(ctx.signal, call.bound) });
  } catch (error) {
    if (ctx.signal?.aborted === true) {
      // The caller gave up: not a studio failure, and nothing to report to it.
      throw ctx.signal.reason;
    }
    throw new CliAbort(
      call.change ? failureFromChange(error, ctx.url, procedure) : failureFromCall(error, ctx.url),
    );
  }
  const parsed = schema.safeParse(answer);
  if (!parsed.success) {
    throw new CliAbort(unexpectedShape(ctx.url, procedure, parsed.error.issues));
  }
  return parsed.data;
}

/**
 * One studio call, bounded by `--timeout`, with its answer checked against the contract
 * schema (oRPC's client does not validate outputs). A failed call or a wrong shape ends the
 * command through `CliAbort`.
 * @throws {CliAbort} with the failure to print.
 */
export const ask = <T>(
  ctx: StudioContext,
  procedure: string,
  schema: Schema<T>,
  call: Call,
): Promise<T> =>
  bounded(ctx, procedure, schema, { run: call, bound: ctx.timeoutMs, change: false });

/**
 * `ask` for a call that queues work or writes (`generate.submit`, `postprocess.run`,
 * `assets.import`). Its server may be busy (hashing LoRAs, importing), so the bound is at least
 * `CHANGE_TIMEOUT_MS`; a failure after the connection was made is reported as "may be queued"
 * (`failureFromChange`), never as "unreachable", so the agent does not repeat the run.
 * @throws {CliAbort} with the failure to print.
 */
export const askChange = <T>(
  ctx: StudioContext,
  procedure: string,
  schema: Schema<T>,
  call: Call,
): Promise<T> =>
  bounded(ctx, procedure, schema, {
    run: call,
    bound: Math.max(ctx.timeoutMs, CHANGE_TIMEOUT_MS),
    change: true,
  });

/** The bound a helper call may be given in place of the change bound, and the option that sets it (named in the failure's advice). */
export interface HelperBound {
  readonly ms: number;
  readonly flag: string;
}

/** A helper call: its procedure's name, the schema its answer is checked against, the call, and the bound that replaces the change bound. */
export interface HelperCall<T> {
  readonly procedure: string;
  readonly schema: Schema<T>;
  readonly call: Call;
  readonly bound?: HelperBound | undefined;
}

/**
 * `askChange` for a helper call (`prompt.correct`, `prompt.describe`, `prompt.detail`): it queues nothing the studio keeps, since the
 * studio drops the call when this request closes. One that is still waiting at the bound is not «may be queued» (exit 6, never run it
 * again) but dropped: while the queue is paused it ends exit 5 `CANCELLED` with `details.reason` `paused` (run it again after the user
 * resumes), else exit 3 `WAIT_TIMED_OUT` saying nothing was queued. `bound` replaces the change bound for a call that may wait longer
 * (a run's own wait); the caller keeps it above `CHANGE_TIMEOUT_MS`.
 * @throws {CliAbort} with the failure to print.
 */
export async function askHelper<T>(ctx: StudioContext, helper: HelperCall<T>): Promise<T> {
  const { procedure, schema, call, bound } = helper;
  const ms = bound?.ms ?? Math.max(ctx.timeoutMs, CHANGE_TIMEOUT_MS);
  try {
    return await bounded(ctx, procedure, schema, { run: call, bound: ms, change: true });
  } catch (error) {
    if (!(error instanceof CliAbort) || error.failure.error.code !== CLI_ERROR_CODES.NO_ANSWER) {
      throw error;
    }
    if (await queuePaused(ctx)) {
      throw new CliAbort({
        exitCode: EXIT_CODES.cancelled,
        error: {
          code: ERROR_CODES.CANCELLED,
          message: `${procedure} waited for the paused queue and was dropped: run it again once the queue is resumed`,
          details: { reason: PAUSED_REASON },
        },
      });
    }
    throw new CliAbort({
      exitCode: EXIT_CODES.waitTimedOut,
      error: {
        code: CLI_ERROR_CODES.WAIT_TIMED_OUT,
        message: `${procedure} did not answer within ${String(Math.ceil(ms / 1000))} s; the studio dropped the call, nothing was queued: run it again with a longer ${bound?.flag ?? '--timeout'}`,
        details: { procedure, timeoutMs: ms },
      },
    });
  }
}

/** Whether the studio's queue is paused now; false when it cannot be read (the first failure then stands). */
export async function queuePaused(ctx: StudioContext): Promise<boolean> {
  try {
    const status = await ask(ctx, 'queue.status', QueueStatusSchema, (client, options) =>
      client.queue.status(undefined, options),
    );
    return status.paused;
  } catch (error) {
    if (error instanceof CliAbort) {
      return false;
    }
    throw error;
  }
}

/**
 * `ask` for a call a `--wait` repeats while the studio works on what it follows (`jobs.list`, `memory.status`, `frames.get`), and
 * for a catalog that reads Hugging Face (`models.catalog`, `loras.hubList`, `llm.hubList`): the bound is at least `POLL_TIMEOUT_MS`, so a poll answered late (a helper's start, a room step) is read, not counted among the
 * lost ones `withRetries` gives up on. A transport failure still ends as `STUDIO_UNREACHABLE`.
 * @throws {CliAbort} with the failure to print.
 */
export const askPoll = <T>(
  ctx: StudioContext,
  procedure: string,
  schema: Schema<T>,
  call: Call,
): Promise<T> =>
  bounded(ctx, procedure, schema, {
    run: call,
    bound: Math.max(ctx.timeoutMs, POLL_TIMEOUT_MS),
    change: false,
  });

/**
 * Locates the studio (`ONART_URL`, `target.port`, the port in the PID file of `target.dataDir`
 * or the environment's data dir, the default) and runs `command` against
 * it; a `CliAbort` from anywhere inside becomes the outcome. `options` carries what `onart mcp` adds
 * (client name, cancellation signal, log sink, progress hook); without them it is `onart`'s behaviour.
 */
export async function withStudio(
  io: CliEnvironment,
  timeoutMs: number,
  command: (ctx: StudioContext) => Promise<CliOutcome>,
  options: StudioOptions = {},
): Promise<CliOutcome> {
  const target = options.target ?? {};
  const url = await locateStudio(io.env, target.dataDir ?? io.dataDir, target.port);
  if (url === undefined) {
    return invalidInput('ONART_URL is not an http(s) URL', { ONART_URL: io.env.ONART_URL });
  }
  const ctx: StudioContext = {
    url,
    timeoutMs,
    client: createStudioClient(url, options.client, options.identity, options.confirmed),
    author: options.author ?? io.author ?? DEFAULT_AUTHOR,
    log: options.log ?? stderrLog(io),
    ...optionalHooks(options, io),
  };
  const outcome = await run(ctx, command);
  if (options.identity !== undefined && 'error' in outcome) {
    await reportFailure(ctx, outcome);
  }
  return outcome;
}

/** The command's outcome: a `CliAbort` from anywhere inside becomes its failure. */
async function run(
  ctx: StudioContext,
  command: (ctx: StudioContext) => Promise<CliOutcome>,
): Promise<CliOutcome> {
  try {
    return await command(ctx);
  } catch (error) {
    if (error instanceof CliAbort) {
      return error.failure;
    }
    throw error;
  }
}

/** How long a report of the command's own failure may take: the command is over, the agent waits for nothing else. */
const REPORT_TIMEOUT_MS = 1500;

/** Whether the studio's log can still read «ок» for this failure: it asked something, and did not answer with the failure itself. */
const reportable = (ctx: StudioContext, failure: CliFailure): boolean =>
  madeCalls(ctx) && !answeredByStudio(failure);

/**
 * Tells the studio's call log how the command ended when it failed on this side: every procedure answered `ok`, so
 * the row would read «ок». A failure the studio answered with is in the log already, and one that is not an `AppError` code
 * (the studio unreachable) has no word the log knows; a wait that timed out has its own, `WAIT_TIMED_OUT`, and is reported. Best effort: any failure here is dropped, never the
 * command's.
 */
async function reportFailure(ctx: StudioContext, failure: CliFailure): Promise<void> {
  const parsed = AgentReportInputSchema.safeParse({ outcome: failure.error.code });
  if (!parsed.success || !reportable(ctx, failure)) {
    return;
  }
  try {
    await ctx.client.agent.report(parsed.data, { signal: AbortSignal.timeout(REPORT_TIMEOUT_MS) });
  } catch {
    // the log is informational; the command already has its answer
  }
}

/** The context fields that exist only when the caller gave them, in the options or in the environment (`runCli` inside the MCP tool). */
const optionalHooks = (
  options: StudioOptions,
  io: CliEnvironment,
): Pick<StudioContext, 'signal' | 'onJobs'> => {
  const signal = options.signal ?? io.signal;
  const onJobs = options.onJobs ?? io.onJobs;
  return { ...(signal && { signal }), ...(onJobs && { onJobs }) };
};

/** The default log sink: one line on the environment's stderr. */
const stderrLog =
  (io: CliEnvironment) =>
  (line: string): void => {
    io.stderr(`${line}\n`);
  };

/** A success outcome. */
export const succeed = <T extends object>(result: T, note: string): CliSuccess<T> => ({
  exitCode: EXIT_CODES.ok,
  result,
  note,
});
