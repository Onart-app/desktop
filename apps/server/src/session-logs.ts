import { stat, truncate } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

import { anonymousWorkspaceIds } from '@onart/core';
import { pino } from 'pino';

import type { AnonymousScope } from './anonymous-scope.ts';
import type { JobId, ProjectId } from '@onart/contracts';
import type { WorkspaceRepository } from '@onart/core';
import type { EngineOutputWriter } from '@onart/infra';
import type { Logger } from 'pino';

/**
 * Where the lines about the anonymous session's work go: nowhere. ComfyUI's validation errors print the
 * prompt, so a log on disk would hold it past the session, and nothing reads a line kept in memory; the lines are dropped where
 * they are routed to the session. None of them reaches the permanent `logs/studio.log` or `logs/engine.log`.
 */
export interface SessionLogs {
  /** The logger for a line about `owner` (a job, project, frame… id): when the id is the anonymous session's, one that drops the line; else `base` itself. */
  of(base: Logger, owner: string | undefined): Logger;
  /**
   * The logger for a line about the session itself, which names no id of it (its start, end or purge): with the session live,
   * one that drops the line; with none live (its rows already purged), `base` writing an error only as its type, code and
   * syscall — never its message, which may carry a path inside the session's folder.
   */
  ofSession(base: Logger): Logger;
  /**
   * Where the engine's output goes while `running` holds the lane: a writer that drops it for a job of the session, judged once per
   * job, so a job that outlived its session's rows (a forced stop waits for nothing) still prints nothing to the engine's log; else
   * none (the engine's own log).
   */
  engineOutput(running: JobId | null): EngineOutputWriter | undefined;
  /**
   * Runs a helper call and, when it is the session's (`owner` is its project), drops what llama-server wrote to `file` while it
   * ran. llama-server is detached and writes its log itself, so its lines cannot be routed as the engine's are: the file is cut
   * back to the size it had before the call, once the server has finished its closing lines. A call of a normal project is left alone.
   */
  llmCall<T>(owner: ProjectId | undefined, file: string, run: () => Promise<T>): Promise<T>;
}

/** How long llama-server is given to print the closing lines of a call (its timings come just after the answer). */
const LLM_LOG_SETTLE_MS = 400;

/** What {@link makeSessionLogs} reads: the one scope of the session's ids, and the workspaces. */
interface SessionLogsDeps {
  readonly scope: Pick<AnonymousScope, 'hidden'>;
  readonly workspaces: Pick<WorkspaceRepository, 'list'>;
}

/** A logger that writes nothing at any level. */
const DROPPED: Logger = pino({ level: 'silent' });

/** An engine writer that keeps nothing. */
const dropOutput: EngineOutputWriter = () => undefined;

/** An error as its kind alone: the message and stack of a file error name its path. */
const bareError = (error: unknown): Record<string, unknown> => {
  const failure = error as Partial<NodeJS.ErrnoException> | null | undefined;
  return { type: failure?.name ?? typeof error, code: failure?.code, syscall: failure?.syscall };
};

/** The size of a file; `undefined` when there is none. */
const sizeOf = (file: string): Promise<number | undefined> =>
  stat(file).then(
    (info) => info.size,
    () => undefined,
  );

/** Builds the routing over the scope: every answer is read at the moment of the line, the engine's output once per job. */
export const makeSessionLogs = (
  scope: SessionLogsDeps['scope'],
  workspaces: SessionLogsDeps['workspaces'],
  settleMs: number = LLM_LOG_SETTLE_MS,
): SessionLogs => {
  let engine: { running: JobId; writer: EngineOutputWriter | undefined } | undefined;
  return {
    of: (base, owner) => (owner !== undefined && scope.hidden(owner) ? DROPPED : base),
    ofSession: (base) =>
      anonymousWorkspaceIds(workspaces.list()).size === 0
        ? base.child({}, { serializers: { err: bareError } })
        : DROPPED,
    engineOutput: (running) => {
      if (running === null) {
        return undefined;
      }
      if (engine?.running !== running) {
        engine = { running, writer: scope.hidden(running) ? dropOutput : undefined };
      }
      return engine.writer;
    },
    llmCall: async (owner, file, run) => {
      if (owner === undefined || !scope.hidden(owner)) {
        return run();
      }
      const before = (await sizeOf(file)) ?? 0;
      try {
        return await run();
      } finally {
        await delay(settleMs);
        // a log that shrank meanwhile was rotated by a start: nothing of the call is left to cut
        if (((await sizeOf(file)) ?? 0) > before) {
          await truncate(file, before).catch(() => undefined); // a file another program holds keeps its lines: the next call cuts again
        }
      }
    },
  };
};
