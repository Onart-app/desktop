import {
  agentRefusal,
  anonymousPromptsIssues,
  AppError,
  confirmNeededMessage,
  isUserClient,
  needsWord,
  PRODUCT_NAME,
} from '@onart/contracts';

import { callerIn } from './remote-guard.ts';

import type { MaintenanceStatus } from '@onart/contracts';
import type { Logger } from 'pino';

/** The procedures that queue work: while the studio is on maintenance an agent may not call them. */
const MAINTENANCE_PROCEDURES: ReadonlySet<string> = new Set(['generate.submit', 'postprocess.run']);

/**
 * Agent guard: every caller that is not one of the user's clients (`USER_CLIENT_NAMES`: `web`, `shell`,
 * `launcher`; `cli`, `mcp`, `curl`, a header in other letters, all are agents) is refused the procedures of
 * `USER_ONLY_PROCEDURES` (the anonymous session's, a frame's drag file) and a `system.shutdown` that forces, with `FORBIDDEN`
 * and the reason. A call that names the anonymous session's set of texts is answered `INVALID_INPUT` exactly as a key nobody has
 * is (`anonymousPromptsIssues`): for an agent that set does not exist. The plumbing the agents' doors call themselves (`events`, `agent.report`) passes. An act with no way back
 * (`needsWord`: a delete for good, the queue cleared, the gallery moved) from such a caller without the user's word, the header
 * `x-onart-confirmed: yes`, answers `CONFIRM_NEEDED` and does nothing; the word is checked before anything is looked up, so a
 * missing id and an id the caller may not know answer alike. While the user's «Обслуговування» is on (`maintenance()` is not
 * null) `generate.submit` and `postprocess.run` from such a caller answer `MAINTENANCE` with `details { message }`:
 * nothing is queued, jobs already queued run on. Runs as an oRPC client interceptor beside the remote guard; `input` is the
 * call's input as it came.
 */
export const agentGuard =
  (log: Logger, maintenance: () => MaintenanceStatus | null = () => null) =>
  async <T>(options: {
    path: readonly string[];
    context: unknown;
    input: unknown;
    next: () => Promise<T>;
  }): Promise<T> => {
    const procedure = options.path.join('.');
    const { client, confirmed } = callerIn(options.context);
    if (isUserClient(client)) {
      return options.next();
    }
    const refusal = agentRefusal(procedure, options.input);
    if (refusal !== undefined) {
      log.warn({ procedure, client }, "refused: the user's procedure");
      throw new AppError('FORBIDDEN', refusal, { details: { procedure } });
    }
    const unknownKey = anonymousPromptsIssues(procedure, options.input);
    if (unknownKey !== undefined) {
      // for an agent the anonymous session's set does not exist: answered as the input check answers a key nobody has, nothing logged
      throw new AppError('INVALID_INPUT', 'The input does not match the contract', {
        details: {
          issues: unknownKey.map(({ path, message }) => ({ path: path.join('.'), message })),
        },
      });
    }
    if (confirmed !== true && needsWord(procedure, options.input)) {
      log.info({ procedure, client }, 'refused: the act needs the user’s word');
      throw new AppError('CONFIRM_NEEDED', confirmNeededMessage(procedure), {
        details: { procedure },
      });
    }
    const paused = MAINTENANCE_PROCEDURES.has(procedure) ? maintenance() : null;
    if (paused !== null) {
      log.info({ procedure, client }, 'refused: the studio is on maintenance');
      throw new AppError(
        'MAINTENANCE',
        `${PRODUCT_NAME} is on maintenance: nothing was queued. ${paused.message}`.trim(),
        { details: { message: paused.message } },
      );
    }
    return options.next();
  };
