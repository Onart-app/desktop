import { AgentStatusSchema, ERROR_CODES, EXIT_CODES, PRODUCT_NAME } from '@onart/contracts';

import { ask, succeed, withStudio } from '../studio-call.ts';

import type { CliEnvironment } from '../environment.ts';
import type { CliFailure } from '../failure.ts';

/**
 * The switch in Settings → Agent as `onart mcp` over stdio sees it: the studio owns it (`agent.mcp.enabled`) and
 * one switch governs both doors. The HTTP form needs no gate: the studio starts and ends that process itself.
 */
export interface McpSwitch {
  /**
   * True only when the studio answered and the switch is off. A studio that is unreachable, older than the switch or slow is
   * **not** off: the tools then fail with their own errors (the agent may start Onart later), never lock the session out.
   */
  readonly isOff: (signal?: AbortSignal) => Promise<boolean>;
}

/** The one stderr line of a `onart mcp` that is refused at its start. */
export const MCP_OFF_LINE = `onart mcp: MCP is off in ${PRODUCT_NAME} — the user turns it on in Settings → Agent. Ask them; do not retry.`;

/** The exit code of a stdio `onart mcp` refused at its start because the switch is off. */
export const MCP_OFF_EXIT = EXIT_CODES.invalidInput;

/**
 * The failure a tool call ends with when the switch is off: before the call (`waited` false) or while it waited (`true`, the jobs it
 * started keep running). `details.mcpOff` lets `hintFor` give the agent its one instruction.
 */
export function mcpOffFailure(waited: boolean): CliFailure {
  return {
    exitCode: EXIT_CODES.invalidInput,
    error: {
      code: ERROR_CODES.FORBIDDEN,
      message: waited
        ? `MCP was switched off in ${PRODUCT_NAME} while this call waited; the session ends. Jobs already queued keep running.`
        : `MCP is off in ${PRODUCT_NAME}: the user turns it on in Settings → Agent. The session ends.`,
      details: { mcpOff: true },
    },
  };
}

/**
 * The switch read from the studio's `agent.status` (located on every call through `ONART_URL`, so a restarted studio is found).
 * `timeoutMs` bounds one look.
 */
export function studioSwitch(io: CliEnvironment, timeoutMs: number): McpSwitch {
  return {
    isOff: async (signal) => {
      const seen: { enabled?: boolean } = {};
      await withStudio(
        io,
        timeoutMs,
        async (ctx) => {
          const status = await ask(ctx, 'agent.status', AgentStatusSchema, (client, options) =>
            client.agent.status(undefined, options),
          );
          seen.enabled = status.enabled;
          return succeed({}, '');
        },
        { client: 'mcp', log: () => undefined, ...(signal && { signal }) },
      ).catch(() => undefined);
      return seen.enabled === false;
    },
  };
}

/** A watcher that polls the switch while a call runs. */
export interface SwitchWatch {
  /** Aborts when the switch is seen off. */
  readonly signal: AbortSignal;
  /** Ends the polling. Idempotent. */
  readonly stop: () => void;
}

/**
 * Polls `gate` every `everyMs` until stopped: the first time it reads off, `signal` aborts, which ends the call's waits at once
 * (never `jobs.cancel`). The timer does not keep the process alive.
 */
export function watchSwitch(gate: McpSwitch, everyMs: number): SwitchWatch {
  const controller = new AbortController();
  let busy = false;
  const timer = setInterval(() => {
    if (busy || controller.signal.aborted) {
      return;
    }
    busy = true;
    void gate
      .isOff(controller.signal)
      .then((off) => {
        if (off) {
          controller.abort(new Error('MCP was switched off'));
        }
      })
      .finally(() => {
        busy = false;
      });
  }, everyMs);
  timer.unref();
  return {
    signal: controller.signal,
    stop: () => {
      clearInterval(timer);
    },
  };
}
