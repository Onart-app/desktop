import { describe, expect, it } from 'vitest';

import { PROCESS_STOP_MS, stopWithin } from './stop-budget.ts';

const never = (): Promise<void> => new Promise(() => undefined);

describe('stopWithin', () => {
  it('waits for every stop and collects the ones that failed', async () => {
    const boom = new Error('kill refused');
    const outcome = await stopWithin(
      [Promise.resolve(), Promise.reject(boom), new Promise((done) => setTimeout(done, 15))],
      1000,
    );
    expect(outcome).toEqual({ failures: [boom], late: false });
  });

  it('cuts off a stop that hangs (a PowerShell call) at the budget and says it was late', async () => {
    const started = Date.now();
    const outcome = await stopWithin([Promise.resolve(), never()], 40);
    expect(outcome.late).toBe(true);
    expect(outcome.failures).toEqual([]);
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('never leaves an unhandled rejection from a stop that fails after the budget', async () => {
    const unhandled: unknown[] = [];
    const listen = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', listen);
    try {
      const outcome = await stopWithin(
        [
          new Promise((_resolve, reject) => {
            setTimeout(() => {
              reject(new Error('late'));
            }, 60);
          }),
        ],
        10,
      );
      expect(outcome.late).toBe(true);
      await new Promise((done) => setTimeout(done, 120));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', listen);
    }
  });

  it('keeps its budget inside what the launcher’s 45 s grace leaves for the engines', () => {
    // listener 2 + abort 5 + this + settles 2 + 2 + 2 + 2 + the database: well under 45 s
    expect(2 + 5 + PROCESS_STOP_MS / 1000 + 2 + 2 + 2 + 2).toBeLessThanOrEqual(40);
  });
});
