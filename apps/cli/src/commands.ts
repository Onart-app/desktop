import {
  AuthorSchema,
  EnvironmentStatusSchema,
  ERROR_CODES,
  EXIT_CODES,
  FrameIdSchema,
  HardwareReportSchema,
  HelperIdSchema,
  HttpsStatusSchema,
  isRecord,
  SubmitResultSchema,
  SystemStatusSchema,
  PRODUCT_NAME,
  resolvePathArg,
} from '@onart/contracts';

import { invalidInput } from './failure.ts';
import { ask, askChange, succeed } from './studio-call.ts';
import { waitForTurn } from './wait.ts';

import type { CliFailure } from './failure.ts';
import type { RunLauncher } from './launcher-process.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { WaitSettings } from './wait.ts';
import type {
  DegridMode,
  ErrorCode,
  ExitCode,
  HttpsStatus,
  IfNotLoaded,
  LlamaEngine,
  PathContext,
  PathPair,
  PostProcessKind,
  PostProcessRequest,
} from '@onart/contracts';

/**
 * `onart status`: `system.status` of the studio, bounded by the context's timeout so a studio
 * that is down ends the call quickly (exit 4). The answer is checked against the contract.
 */
export async function statusCommand(ctx: StudioContext): Promise<CliOutcome> {
  const status = await ask(ctx, 'system.status', SystemStatusSchema, (client, options) =>
    client.system.status(undefined, options),
  );
  const queue = status.queue;
  return succeed(
    status,
    `${PRODUCT_NAME} ${status.version} at ${ctx.url}: engine ${status.engine.state}, ` +
      `queue ${String(queue.queued)} queued${queue.paused ? ' (paused)' : ''}` +
      (status.maintenance
        ? `, on maintenance: ${status.maintenance.message || '(no message)'}`
        : ''),
  );
}

/**
 * `onart hardware [--refresh]`: `system.hardware`, what this PC runs locally: the adapters it was read from, the torch build, the
 * tier and how each local model fits. The answer is the last read; `--refresh` reads the PC again (a second or two).
 */
export async function hardwareCommand(
  ctx: StudioContext,
  options: { readonly refresh?: boolean | undefined },
): Promise<CliOutcome> {
  const report = await ask(ctx, 'system.hardware', HardwareReportSchema, (client, request) =>
    client.system.hardware(options.refresh === true ? { refresh: true } : undefined, request),
  );
  return succeed(
    report,
    `${report.device?.name ?? 'no graphics card'}: torch build ${report.build}, local models ${report.tier}` +
      (report.warnings.length > 0 ? ` (${report.warnings.join(', ')})` : ''),
  );
}

/**
 * `onart environment [--update [engine]]`: `environment.status`, where the engine's environment stands: not installed, installing (the step),
 * installed, needs sync or failed. A status that needs sync names what differs from what the app pins (`which`: `comfyui`, `packages`,
 * `pack`) and the ComfyUI version it brings (`to`); the status that ends an update carries `updated` (`which`, `from`, `to`). A failed
 * install carries its typed reason (`failure.kind`) and the way out (`failure.way`), as the window words them. The status also carries
 * llama-server's state (`llama`): its build, the build the app ships (`pinned`) and `update` when that is newer, the run going (`updating`:
 * step, `from`, `to`) or the last failure (`failed`, the typed reason).
 * With `--update` it is `environment.sync`: the pinned engine is built in a folder beside the one in use and put in use when it
 * passes its checks, with no job running; the answer is the status once the run is accepted (`installing`), and `onart environment`
 * follows it. An engine that needs no update answers its status and does nothing. `--update llama` does the same for llama.cpp, and
 * downloads the pinned build when none is there (what the window's «Завантажити рушій» and «Оновити рушій» do).
 */
export async function environmentCommand(
  ctx: StudioContext,
  options: { readonly update?: boolean | string | undefined } = {},
): Promise<CliOutcome> {
  const engine = options.update === 'llama' ? 'llama' : undefined;
  if (
    typeof options.update === 'string' &&
    options.update !== 'llama' &&
    options.update !== 'comfy'
  ) {
    return invalidInput(`--update takes comfy or llama, not "${options.update}"`, {
      update: options.update,
    });
  }
  const status =
    options.update === undefined || options.update === false
      ? await ask(ctx, 'environment.status', EnvironmentStatusSchema, (client, request) =>
          client.environment.status(undefined, request),
        )
      : await updated(ctx, engine);
  const failed =
    status.state === 'failed'
      ? `: ${status.failure === undefined ? status.reason : `${status.failure.kind}, way out ${status.failure.way}`}` +
        (status.retry === undefined ? '' : ` (retry: ${status.retry})`)
      : '';
  return succeed(status, `engine environment ${status.state}${failed}${llamaLine(status.llama)}`);
}

/** The update of one engine: ComfyUI's sync; llama.cpp's download when none is there, else its update. */
async function updated(ctx: StudioContext, engine: 'llama' | undefined) {
  if (engine === undefined) {
    return askChange(ctx, 'environment.sync', EnvironmentStatusSchema, (client, request) =>
      client.environment.sync(undefined, request),
    );
  }
  const now = await ask(ctx, 'environment.status', EnvironmentStatusSchema, (client, request) =>
    client.environment.status(undefined, request),
  );
  const missing =
    now.llama?.state === 'not-supplied' ||
    (now.llama?.state === 'failed' && now.llama.retry === 'install');
  return askChange(
    ctx,
    missing ? 'environment.install' : 'environment.sync',
    EnvironmentStatusSchema,
    (client, request) =>
      missing
        ? client.environment.install({ engine }, request)
        : client.environment.sync({ engine }, request),
  );
}

/** The end of the line `onart environment` prints: llama-server's build, the update, the run or the failure; nothing when the studio did not say. */
function llamaLine(llama: LlamaEngine | undefined): string {
  switch (llama?.state) {
    case undefined:
      return '';
    case 'not-supplied':
      return `; llama-server not supplied${llama.pinned === undefined ? '' : ` (b${String(llama.pinned)} can be downloaded)`}`;
    case 'supplied': {
      const build = llama.build === undefined ? '' : ` b${String(llama.build)}`;
      const newer = llama.pinned === undefined ? '' : ` b${String(llama.pinned)}`;
      return `; llama-server${build}${llama.update ? ` (update available:${newer})` : ''}`;
    }
    case 'updating':
      return `; llama-server updating to b${String(llama.to)}: step ${String(llama.index)} of ${String(llama.total)} (${llama.step})`;
    case 'failed':
      return `; llama-server update failed: ${llama.failure.kind}, way out ${llama.failure.way} (retry: ${llama.retry})`;
  }
}

/** `onart where <path>`: the `{ win, wsl }` pair of a path typed in any form (exit 1 if none). */
export function whereCommand(input: string, context: PathContext): CliOutcome<PathPair> {
  try {
    const pair = resolvePathArg(input, context);
    return { exitCode: EXIT_CODES.ok, result: pair, note: pair.win };
  } catch (error) {
    if (error instanceof RangeError) {
      return invalidInput(error.message, { path: input });
    }
    throw error;
  }
}

/** The procedures `onart pp` names, by their short CLI name (`onart pp 2048 <frame>`, `onart pp upscale <frame> --scale 2`). */
export const PP_PROCEDURES: Readonly<Record<string, PostProcessKind>> = {
  '2048': 'upscale-2048',
  upscale: 'upscale',
  cutout: 'cutout',
  restore: 'restore',
  whiten: 'whiten',
};

/** What `onart pp` was given. */
interface PostProcessArgs {
  /** The procedure's short name, a key of `PP_PROCEDURES`. */
  readonly procedure: string;
  readonly frame: string;
  readonly author?: string | undefined;
  readonly force?: boolean | undefined;
  /** `--if-not-loaded`: the procedure's model not in memory; absent, the studio derives it from the caller (`onart` refuses). */
  readonly ifNotLoaded?: IfNotLoaded | undefined;
  /** `--scale`: the factor of an `upscale` (one of this and `longSide`). */
  readonly scale?: number | undefined;
  /** `--long-side`: the long side in px an `upscale` ends at. */
  readonly longSide?: number | undefined;
  /** `--helper`: a row id of the catalog (`upscaler:<file>`, `cutout:<file>`, `restorer:<file>`) to run in place of the picked model, this call only. */
  readonly helper?: string | undefined;
  /** `--degrid`: `on`, `off` or `auto` for an upscale, this call only. */
  readonly degrid?: DegridMode | undefined;
}

/** The size of an `upscale` from `--scale` or `--long-side`, or why they do not fit the procedure. */
function upscaleSizeOf(
  kind: PostProcessKind,
  args: Pick<PostProcessArgs, 'scale' | 'longSide'>,
): Pick<PostProcessRequest, 'upscale'> | CliFailure {
  const { scale, longSide } = args;
  if (kind !== 'upscale') {
    return scale === undefined && longSide === undefined
      ? {}
      : invalidInput('--scale and --long-side belong to `pp upscale`', { kind });
  }
  if (scale !== undefined && longSide === undefined) {
    return { upscale: { scale } };
  }
  if (longSide !== undefined && scale === undefined) {
    return { upscale: { longSide } };
  }
  return invalidInput('`pp upscale` takes --scale <n> or --long-side <px>, one of them', {
    scale,
    longSide,
  });
}

/** The `--helper` row id as a request field, or why it is no row id. */
function helperOf(id: string | undefined): Pick<PostProcessRequest, 'helper'> | CliFailure {
  if (id === undefined) {
    return {};
  }
  const parsed = HelperIdSchema.safeParse(id);
  return parsed.success
    ? { helper: parsed.data }
    : invalidInput(`"${id}" is not a helper row id (<kind>:<file>, as in onart helpers)`, {
        helper: id,
      });
}

/** Checks what `onart pp` was given before any call: the input for the studio, or a refusal. */
function postProcessInput(
  args: PostProcessArgs,
  fallbackAuthor: string,
): PostProcessRequest | CliFailure {
  const kind = Object.hasOwn(PP_PROCEDURES, args.procedure)
    ? PP_PROCEDURES[args.procedure]
    : undefined;
  if (kind === undefined) {
    return invalidInput(
      `Unknown procedure "${args.procedure}"; known: ${Object.keys(PP_PROCEDURES).join(', ')}`,
      { procedure: args.procedure },
    );
  }
  const frameId = FrameIdSchema.safeParse(args.frame);
  if (!frameId.success) {
    return invalidInput(`"${args.frame}" is not a frame id (frm_ and 10 characters)`, {
      frame: args.frame,
    });
  }
  const size = upscaleSizeOf(kind, args);
  if ('error' in size) {
    return size;
  }
  const helper = helperOf(args.helper);
  if ('error' in helper) {
    return helper;
  }
  const author = AuthorSchema.safeParse(args.author ?? fallbackAuthor);
  if (!author.success) {
    return invalidInput(`"${args.author ?? ''}" is not an author: use user or agent:<name>`, {
      author: args.author,
    });
  }
  return {
    frameId: frameId.data,
    kind,
    ...size,
    ...helper,
    ...(args.degrid === undefined ? {} : { degrid: args.degrid }),
    author: author.data,
    ...(args.force === true ? { force: true } : {}),
    ...(args.ifNotLoaded === undefined ? {} : { ifNotLoaded: args.ifNotLoaded }),
  };
}

/**
 * `onart pp <procedure> <frame> [--author a] [--force] [--wait]` (`postprocess.run`): queues a
 * procedure on a frame — `2048` is degrid → the picked upscaler → Lanczos to a 2048 long side, `upscale` the same to `--scale` or
 * `--long-side`; `--helper` names the model for this call, `--degrid on|off` the degrid — and
 * prints the submit result (turn, job id, or the cached child frame); with `wait` it follows
 * the job to the end and prints the child frame like `onart run --wait`. The author defaults to
 * `agent:cli`.
 */
export async function postProcessCommand(
  ctx: StudioContext,
  args: PostProcessArgs,
  wait?: WaitSettings,
): Promise<CliOutcome> {
  const input = postProcessInput(args, ctx.author);
  if ('error' in input) {
    return input;
  }
  const submitted = await askChange(ctx, 'postprocess.run', SubmitResultSchema, (client, options) =>
    client.postprocess.run(input, options),
  );
  if (wait !== undefined) {
    return waitForTurn(ctx, submitted, wait);
  }
  const cached = submitted.cached[0];
  return succeed(
    submitted,
    cached === undefined
      ? `queued ${submitted.jobIds.join(', ')} (${input.kind} of ${input.frameId})`
      : `already done: ${cached.frameId}`,
  );
}

const KNOWN_EXIT_CODES = new Set<number>(Object.values(EXIT_CODES));

interface LauncherError {
  readonly code: ErrorCode;
  readonly message: string;
  readonly details?: Readonly<Record<string, unknown>>;
}

const asLauncherError = (value: unknown): LauncherError | undefined =>
  isRecord(value) &&
  typeof value.code === 'string' &&
  Object.hasOwn(ERROR_CODES, value.code) &&
  typeof value.message === 'string'
    ? (value as unknown as LauncherError)
    : undefined;

/**
 * The launcher's refusal to stop a studio that holds the user's private session, worded for an agent: it reads as unsaved work and
 * names no kind of it. Any other error stays as it came. The studio words the same refusal the same way for an agent client.
 */
function unsavedWork(error: LauncherError): LauncherError {
  return error.code === ERROR_CODES.CONFLICT && error.details?.reason === 'anonymous'
    ? {
        code: error.code,
        message:
          'The user has unsaved work open in the studio: ask the user to close it before the studio is stopped',
        details: { reason: 'unsaved' },
      }
    : error;
}

/**
 * `onart up [--open]` / `onart down`: runs the launcher (`apps/server/src/launcher/main.ts`) as
 * a separate process and passes its one JSON object on; its exit code stays the outcome's.
 */
export async function launcherCommand(
  args: readonly string[],
  run: RunLauncher,
): Promise<CliOutcome> {
  const launched = await run(args);
  const lastLine = launched.stdout.trim().split('\n').at(-1) ?? '';
  let parsed: unknown;
  try {
    parsed = JSON.parse(lastLine);
  } catch {
    parsed = undefined;
  }
  const note = launched.stderr.trim();
  const exitCode = launched.exitCode ?? EXIT_CODES.jobFailed;
  if (isRecord(parsed) && exitCode === EXIT_CODES.ok && !('error' in parsed)) {
    return { exitCode: EXIT_CODES.ok, result: parsed, note };
  }
  const error = isRecord(parsed) ? asLauncherError(parsed.error) : undefined;
  return {
    exitCode: KNOWN_EXIT_CODES.has(exitCode) ? (exitCode as ExitCode) : EXIT_CODES.jobFailed,
    error:
      error === undefined
        ? {
            code: ERROR_CODES.INTERNAL,
            message: `The launcher ended with exit ${String(launched.exitCode)} and no result: ${note || '(no output)'}`,
          }
        : unsavedWork(error),
  };
}

/** Why the https door is shut: access is off, or it is on and the door could not open (a held port, a certificate): no other device is served then. */
const closedWord = (problem: HttpsStatus['problem']): string => {
  if (problem === null) {
    return 'https is closed: turn on access from other devices';
  }
  return problem.reason === 'busy'
    ? `https could not open: port ${String(problem.port)} is held by another program; no other device is served`
    : 'https could not open: the certificate could not be made; no other device is served';
};

/**
 * `onart https-check`: `https.status`, where https for other devices stands: whether the door is open, the check page's
 * addresses to open on a phone, the fingerprint of the root to compare there, and the last runs each device posted. The
 * root's key is never in the answer.
 */
export async function httpsCheckCommand(ctx: StudioContext): Promise<CliOutcome> {
  const status = await ask(ctx, 'https.status', HttpsStatusSchema, (client, request) =>
    client.https.status(undefined, request),
  );
  const state = status.on
    ? `https is open on port ${String(status.port)}; open ${status.urls[0] ?? 'the check page'} on the device`
    : closedWord(status.problem);
  return succeed(status, `${state}; ${String(status.checks.length)} check run(s) so far`);
}
