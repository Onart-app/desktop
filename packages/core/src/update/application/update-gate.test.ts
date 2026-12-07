import { describe, expect, it } from 'vitest';

import { makeUpdateGate } from './update-gate.ts';

describe('the update gate', () => {
  it('refuses new work as updating from the copy to the stop, counts work let in, and opens again when the act ends', async () => {
    const gate = makeUpdateGate();
    let finish: (() => void) | undefined;
    const slow = gate.guard(
      () =>
        new Promise<string>((resolve) => {
          finish = () => {
            resolve('done');
          };
        }),
    );
    expect(gate.inFlight()).toBe(1);
    finish?.();
    await expect(slow).resolves.toBe('done');
    expect(gate.inFlight()).toBe(0);

    for (const state of [
      { state: 'copying' },
      { state: 'stopping', installer: 'a.exe' },
    ] as const) {
      gate.follow(state);
      await expect(gate.guard(() => Promise.resolve(1))).rejects.toMatchObject({
        code: 'CONFLICT',
        details: { reason: 'updating' },
      });
    }
    expect(gate.inFlight()).toBe(0);

    gate.follow({ state: 'failed', stage: 'stopping', reason: 'no-shell' });
    await expect(gate.guard(() => Promise.resolve(1))).resolves.toBe(1);
  });

  it('makes way for another copy only while nothing holds the studio, then keeps new work out', async () => {
    const gate = makeUpdateGate();
    let holds: readonly { kind: 'queue'; job: null }[] = [{ kind: 'queue', job: null }];
    gate.readWork({ holds: () => Promise.resolve(holds) });

    await expect(gate.makeWay('other-copy')).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'busy', holds: [{ kind: 'queue', job: null }] },
    });
    expect(gate.madeWay()).toBeUndefined();
    await expect(gate.guard(() => Promise.resolve(1))).resolves.toBe(1);

    holds = [];
    await gate.makeWay('other-copy');
    expect(gate.madeWay()).toBe('other-copy');
    await expect(gate.guard(() => Promise.resolve(1))).rejects.toMatchObject({
      details: { reason: 'updating' },
    });
  });
});
