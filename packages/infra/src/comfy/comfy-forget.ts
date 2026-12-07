import { conflictRefusal } from '@onart/core';

import { engineFilePath } from './collect-outputs.ts';
import { engineUnreachable } from './comfy-errors.ts';
import { comfyCall } from './comfy-http.ts';
import { historyOutputs, outputFiles, queueHolds } from './comfy-messages.ts';
import { forgetJobFiles } from './forget-files.ts';

import type { EngineTrace } from '@onart/core';

/** How many jobs' prompt ids the driver keeps for `forget` (a bounded memory). */
const PROMPTS_KEPT = 32;

/**
 * The prompt ids each recent job posted (a retry posts again), oldest job first: what `forget` deletes from `/history`.
 * Bounded by {@link PROMPTS_KEPT}: a job is forgotten right after it ends, so only the latest few are ever asked for.
 */
export type JobPrompts = Map<string, string[]>;

/** Remembers a job's prompt; the oldest job goes past the bound. */
export const notePrompt = (prompts: JobPrompts, jobId: string, promptId: string): void => {
  const earlier = prompts.get(jobId) ?? [];
  prompts.delete(jobId); // re-inserted last: the newest job is the last to go
  prompts.set(jobId, [...earlier, promptId]);
  for (const oldest of prompts.keys()) {
    if (prompts.size <= PROMPTS_KEPT) {
      break;
    }
    prompts.delete(oldest);
  }
};

/** The files `/history` reports for the prompts, each proven inside its engine folder; none when an entry is gone. */
const historyFiles = async (
  engineDir: string,
  port: number,
  promptIds: readonly string[],
): Promise<string[]> => {
  const files: string[] = [];
  for (const promptId of promptIds) {
    const history = await comfyCall(port, 'GET', `/history/${promptId}`);
    for (const output of Object.values(historyOutputs(history.body, promptId) ?? {})) {
      for (const file of outputFiles(output)) {
        const placed = engineFilePath(engineDir, file);
        if (placed !== undefined) {
          files.push(placed.path);
        }
      }
    }
  }
  return files;
};

/** Throws unless a call that changes the engine's memory answered 200. */
const requireOk = (what: string, status: number): void => {
  if (status !== 200) {
    throw engineUnreachable(`${what} answered ${String(status)}`);
  }
};

/**
 * What the running engine remembers of the job, forgotten: its prompts' `/history` entries (their reported files are
 * returned for removal), the pictures its prompts kept and the inputs `inputs` names in the engine's memory (`POST
 * /onart/forget-memory`: `inputs` already leaves out what a live job stages), and the log lines it
 * keeps in memory for `GET /internal/logs` (`POST /onart/forget-logs`, our route in `onart_ops`: the session's
 * validation and exception text is in them).
 */
const forgetInEngine = async (
  { engineDir, port }: { engineDir: string; port: number },
  promptIds: readonly string[],
  inputs: readonly string[],
  reported: string[],
): Promise<void> => {
  if (promptIds.length > 0) {
    reported.push(...(await historyFiles(engineDir, port, promptIds)));
    const answer = await comfyCall(port, 'POST', '/history', { delete: promptIds });
    requireOk('POST /history', answer.status);
  }
  // the logs before the newer route: an engine started before it (404) still forgets the session's text
  const logs = await comfyCall(port, 'POST', '/onart/forget-logs');
  requireOk('POST /onart/forget-logs', logs.status);
  if (promptIds.length > 0 || inputs.length > 0) {
    const memory = await comfyCall(port, 'POST', '/onart/forget-memory', {
      promptIds,
      keys: inputs,
    });
    requireOk('POST /onart/forget-memory', memory.status);
  }
};

/**
 * Whether `GET /queue` still lists one of the prompts: a run our side ended (the cancel's wait ran out, the watchdog fired)
 * while ComfyUI goes on, and will write its files after. False when the engine does not answer: the calls that follow fail too.
 */
const stillQueued = async (port: number, promptIds: readonly string[]): Promise<boolean> => {
  if (promptIds.length === 0) {
    return false;
  }
  const listing = await comfyCall(port, 'GET', '/queue').catch(() => undefined);
  return promptIds.some((promptId) => queueHolds(listing?.body, promptId) === true);
};

/**
 * `Engine.forget` of ComfyUI: while the engine runs (`port`), reads the job's prompts' outputs from `/history`,
 * deletes those entries (`POST /history { delete }`), drops what the engine kept in memory for the job (its taken-by-nobody
 * pictures and its stashed inputs) and clears the engine's in-memory log — a stopped engine kept neither,
 * and its temp folder is cleared at its next start — then removes the job's files from the engine folders
 * (`forgetJobFiles`). The files go also when the engine does not answer (it died, or a call timed out): its error is thrown
 * after, so the caller still logs it. The job's prompt ids are dropped only once the engine forgot them (or it is stopped),
 * so a retry still finds its `/history` entries.
 * @throws {AppError} `CONFLICT` (`details.reason: 'busy'`) while ComfyUI still holds one of the job's prompts: nothing is
 * touched, since the prompt will write its files after; a later forget (or one with the engine stopped) does it.
 */
export const forgetComfyJob = async (
  prompts: JobPrompts,
  engineDir: string,
  port: number | undefined,
  trace: EngineTrace,
): Promise<void> => {
  const promptIds = prompts.get(trace.jobId) ?? [];
  if (port !== undefined && (await stillQueued(port, promptIds))) {
    throw conflictRefusal('busy', `The engine still runs a prompt of job ${trace.jobId}`, {
      jobId: trace.jobId,
    });
  }
  const reported: string[] = [];
  try {
    if (port !== undefined) {
      await forgetInEngine({ engineDir, port }, promptIds, trace.inputs, reported);
    }
    prompts.delete(trace.jobId);
  } finally {
    await forgetJobFiles(engineDir, trace, reported);
  }
};
