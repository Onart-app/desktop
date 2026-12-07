import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { UI_REPLY_WAIT_MS } from '@onart/contracts';

import type {
  UiCommandInput,
  UiLogInput,
  UiLogResult,
  UiReplyInput,
  UiResult,
} from '@onart/contracts';
import type { EventBus } from '@onart/core';

/** The front's log is rotated to `web.old.log` when it grows past this (bytes): one old copy stays. */
const WEB_LOG_ROTATE_BYTES = 1024 * 1024;

/** The router's `ui` use cases. */
export interface UiRoutes {
  /** `ui.command`: publishes the command and waits for the window's answer. */
  uiCommand: (input: UiCommandInput, signal?: AbortSignal) => Promise<UiResult>;
  /** `ui.reply`: a window's answer; `accepted` says whether a caller still waited. */
  uiReply: (input: UiReplyInput) => { accepted: boolean };
  /** `ui.log`: appends the front's lines to `logs/web.log`. */
  uiLog: (input: UiLogInput) => UiLogResult;
}

/** What {@link buildUi} is made from. */
interface UiDeps {
  bus: Pick<EventBus, 'publish'>;
  /** The data folder; the front's log is `<dataDir>/logs/web.log`. */
  dataDir: string;
  /** How long a command waits for an answer; the contract's wait unless a test shortens it. */
  waitMs?: number;
  /** The log's rotation size; tests shorten it. */
  rotateBytes?: number;
  /** Time for the log lines. */
  now?: () => Date;
}

/** Moves a full `web.log` to `web.old.log` (replacing the older copy). A file another program holds stays and is appended to. */
function rotate(file: string, maxBytes: number): void {
  try {
    if (statSync(file).size <= maxBytes) {
      return;
    }
    const old = join(dirname(file), 'web.old.log');
    rmSync(old, { force: true });
    renameSync(file, old);
  } catch {
    // no log yet, or a program holds it: the next append goes on into the same file, nothing is lost
  }
}

/**
 * The door to the open window: a command is an event, the window's reply resolves the waiting call, and the first
 * reply wins. A call that gets none in {@link UI_REPLY_WAIT_MS} answers `no-window`. Pending calls are kept only while they wait.
 * The front's log lines are appended as pino-shaped JSON to `<dataDir>/logs/web.log`.
 */
export function buildUi(deps: UiDeps): UiRoutes {
  const waiting = new Map<string, (result: UiResult) => void>();
  const file = join(deps.dataDir, 'logs', 'web.log');
  const waitMs = deps.waitMs ?? UI_REPLY_WAIT_MS;
  const rotateBytes = deps.rotateBytes ?? WEB_LOG_ROTATE_BYTES;
  const now = deps.now ?? (() => new Date());
  return {
    uiCommand: (input, signal) =>
      new Promise<UiResult>((resolve) => {
        const id = randomUUID();
        const settle = (result: UiResult): void => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
          waiting.delete(id);
          resolve(result);
        };
        const onAbort = (): void => {
          settle({ done: false, reason: 'no-window' });
        };
        const timer = setTimeout(onAbort, waitMs);
        waiting.set(id, settle);
        signal?.addEventListener('abort', onAbort, { once: true });
        deps.bus.publish({ type: 'ui.command', data: { id, command: input.command } });
      }),
    uiReply: (input) => {
      const settle = waiting.get(input.id);
      if (settle === undefined) {
        return { accepted: false };
      }
      settle({
        done: input.done,
        ...(input.reason === undefined ? {} : { reason: input.reason }),
        ...(input.result === undefined ? {} : { result: input.result }),
      });
      return { accepted: true };
    },
    uiLog: (input) => {
      mkdirSync(dirname(file), { recursive: true });
      rotate(file, rotateBytes);
      const time = now().toISOString();
      const text = input.lines
        .map((line) =>
          JSON.stringify({
            level: line.level,
            time,
            module: 'web',
            src: line.source,
            msg: line.text,
          }),
        )
        .join('\n');
      appendFileSync(file, `${text}\n`);
      return { written: input.lines.length };
    },
  };
}
