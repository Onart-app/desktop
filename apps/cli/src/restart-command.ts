import {
  ActiveDownloadsSchema,
  CLI_ERROR_CODES,
  ERROR_CODES,
  EXIT_CODES,
  queueHasWork,
  restartRefusals,
  StartEngineResultSchema,
  StopEngineResultSchema,
  SystemStatusSchema,
} from '@onart/contracts';

import { launcherCommand } from './commands.ts';
import { CliAbort } from './failure.ts';
import { runLauncher } from './launcher-process.ts';
import { ask, askChange, succeed, withStudio } from './studio-call.ts';
import { resolveLauncherTarget, resolveStatusTarget } from './studio-target.ts';

import type { CliEnvironment } from './environment.ts';
import type { CliFailure } from './failure.ts';
import type { CallIdentity } from './call-identity.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type { TargetOptions } from './studio-target.ts';
import type { RestartState } from '@onart/contracts';

/** What `onart restart` restarts: the backend (the studio process), the engine (ComfyUI), the helper (llama-server) or the window's page. */
export const RESTART_TARGETS = ['back', 'engine', 'llm', 'front'] as const;

/** What the backend's restart looks at before it stops anything: the lane and the downloads. */
const lookAtWork = async (ctx: StudioContext): Promise<CliOutcome> => {
  const status = await ask(ctx, 'system.status', SystemStatusSchema, (client, options) =>
    client.system.status(undefined, options),
  );
  const { downloads } = await ask(
    ctx,
    'models.downloads',
    ActiveDownloadsSchema,
    (client, options) => client.models.downloads(undefined, options),
  );
  return succeed({ busy: queueHasWork(status.queue), downloads: downloads.length }, '');
};

/** True for the failure of a studio that does not answer: nothing runs, so there is nothing to wait for. */
const unreachable = (outcome: CliOutcome): boolean =>
  'error' in outcome && outcome.error.code === CLI_ERROR_CODES.STUDIO_UNREACHABLE;

/** The refusal of a restart that would stop work: nothing was stopped; `details.refused` says why. */
const refused = (reasons: readonly string[]): CliFailure => ({
  exitCode: EXIT_CODES.invalidInput,
  error: {
    code: ERROR_CODES.CONFLICT,
    message: `Not restarted: ${reasons.join('; ')}. Wait for it, or ask the user`,
    details: { reason: 'busy', refused: reasons },
  },
});

/**
 * `onart restart back`: the studio process stops (`down`) and starts again (`up`). Refused, with nothing stopped, while a job or a
 * helper call holds the lane or a download is queued or running (`restartRefusals`); the user's unsaved work is refused by the
 * stop itself, worded without a name. A studio that is not running is only started. The target is `--port` / `--data-dir` / `ONART_URL`,
 * as for `up` and `down`.
 */
export async function restartBackCommand(
  io: CliEnvironment,
  timeoutMs: number,
  options: TargetOptions,
  identity?: CallIdentity,
): Promise<CliOutcome> {
  const down = await resolveLauncherTarget(io, 'down', options);
  if ('error' in down) return down;
  const up = await resolveLauncherTarget(io, 'up', options);
  if ('error' in up) return up;
  const target = resolveStatusTarget(io, options);
  if ('error' in target) return target;
  const seen = await withStudio(io, timeoutMs, lookAtWork, {
    target,
    ...(identity !== undefined && { identity }),
  });
  const run = io.launcher ?? runLauncher;
  if (!unreachable(seen)) {
    if ('error' in seen) return seen;
    const reasons = restartRefusals(seen.result as RestartState);
    if (reasons.length > 0) return refused(reasons);
    const stopped = await launcherCommand(down.args, run);
    if ('error' in stopped) return stopped;
  }
  const started = await launcherCommand(up.args, run);
  return 'error' in started
    ? started
    : succeed({ restarted: 'back', ...started.result }, 'restarted');
}

/**
 * `onart restart engine`: the engine stops (`system.stopEngine`, refused while a job holds it) and starts again with no model
 * loaded (`system.startEngine`, which brings up the GPU engines only). An engine that was stopped and is not among those started
 * (the no-GPU stub) stays down until the next job needs it: the answer says so in `note`. A start that fails after the stop
 * says what was stopped.
 */
export async function restartEngineCommand(ctx: StudioContext): Promise<CliOutcome> {
  const { stopped } = await askChange(
    ctx,
    'system.stopEngine',
    StopEngineResultSchema,
    (client, options) => client.system.stopEngine(undefined, options),
  );
  let started: readonly string[];
  try {
    ({ started } = await askChange(
      ctx,
      'system.startEngine',
      StartEngineResultSchema,
      (client, options) => client.system.startEngine(undefined, options),
    ));
  } catch (error) {
    if (!(error instanceof CliAbort) || stopped.length === 0) throw error;
    const { failure } = error;
    throw new CliAbort({
      ...failure,
      error: {
        ...failure.error,
        message: `The engine (${stopped.join(', ')}) was stopped but did not start again: ${failure.error.message}`,
        details: { ...failure.error.details, stopped },
      },
    });
  }
  const left = stopped.filter((kind) => !started.includes(kind));
  return succeed(
    {
      restarted: 'engine',
      stopped,
      started,
      ...(left.length > 0 && {
        note: `${left.join(', ')} stopped and is not started again here: it starts with the next job that needs it`,
      }),
    },
    'engine restarted',
  );
}
