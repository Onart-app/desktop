import {
  DOOR_REFUSAL,
  ERROR_CODES,
  EXIT_CODES,
  PROVIDER_FAILURE_REASONS,
  SKIP_REFUSAL,
} from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { withHints } from './error-hints.ts';

import type { CliFailure } from './failure.ts';

const failure = (code: CliFailure['error']['code'], reason: string, exitCode = 2): CliFailure => ({
  exitCode: exitCode as CliFailure['exitCode'],
  error: { code, message: 'x', details: { reason } },
});

describe('the hints of a refused skip', () => {
  it('words each refusal, and sends a job that does not run to the active jobs', () => {
    for (const reason of Object.values(SKIP_REFUSAL)) {
      const hinted = withHints(failure(ERROR_CODES.CONFLICT, reason, EXIT_CODES.invalidInput), {
        argv: [],
        path: [],
        usage: undefined,
      });
      expect(typeof hinted.error.details?.hint, reason).toBe('string');
      expect(hinted.error.next, reason).toBe(
        reason === SKIP_REFUSAL.notRunning ? 'onart jobs --active' : undefined,
      );
    }
  });
});

describe('the hints of a refused raise', () => {
  it('words each refusal of more frames, and sends none of them to the models', () => {
    for (const reason of [
      DOOR_REFUSAL.turnEnded,
      DOOR_REFUSAL.seedTaken,
      DOOR_REFUSAL.notGenerate,
    ]) {
      const hinted = withHints(failure(ERROR_CODES.CONFLICT, reason, EXIT_CODES.invalidInput), {
        argv: [],
        path: [],
        usage: undefined,
      });
      expect(typeof hinted.error.details?.hint, reason).toBe('string');
      expect(hinted.error.next, reason).toBeUndefined();
    }
  });
});

describe('the hints of a remote model', () => {
  it('words each refusal and each way a provider call failed, sends a refusal to the models that run here and never to the engine’s log', () => {
    const refusals = [
      [ERROR_CODES.ENGINE_UNAVAILABLE, DOOR_REFUSAL.providerKeyMissing, EXIT_CODES.jobFailed],
      [ERROR_CODES.CONFLICT, DOOR_REFUSAL.remoteModel, EXIT_CODES.invalidInput],
      [ERROR_CODES.FORBIDDEN, DOOR_REFUSAL.agentCannotSpend, EXIT_CODES.invalidInput],
      [ERROR_CODES.CONFLICT, DOOR_REFUSAL.spendLimit, EXIT_CODES.invalidInput],
      [ERROR_CODES.CONFLICT, DOOR_REFUSAL.priceUnknown, EXIT_CODES.invalidInput],
    ] as const;
    for (const [code, reason, exit] of refusals) {
      const hinted = withHints(failure(code, reason, exit), {
        argv: [],
        path: [],
        usage: undefined,
      });
      expect(hinted.error, reason).toMatchObject({ next: 'onart models' });
      expect(typeof hinted.error.details?.hint, reason).toBe('string');
    }
    for (const reason of PROVIDER_FAILURE_REASONS) {
      const hinted = withHints(failure(ERROR_CODES.PROVIDER_FAILED, reason), {
        argv: [],
        path: [],
        usage: undefined,
      });
      expect(typeof hinted.error.details?.hint, reason).toBe('string');
      expect(hinted.error.next, reason).toBeUndefined();
    }
  });
});
