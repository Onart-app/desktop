import { describe, expect, it } from 'vitest';

import { BYTES_EVENT_STEP, makeByteMeter } from './byte-meter.ts';

import type { Schedule } from './byte-meter.ts';
import type { InstallStepId } from './types.ts';

const MIB = 1024 ** 2;

/** A meter whose gathering timer is the test's: `fire` runs what was scheduled; `told` lists the steps each event named. */
const setup = () => {
  const told: InstallStepId[] = [];
  let waiting: (() => void) | undefined;
  const schedule: Schedule = (fn) => {
    waiting = fn;
    return () => {
      waiting = undefined;
    };
  };
  const { meter, tally } = makeByteMeter((step) => told.push(step), schedule);
  return {
    meter,
    tally,
    told,
    fire: () => {
      const run = waiting;
      waiting = undefined;
      run?.();
    },
  };
};

describe('makeByteMeter', () => {
  it('tells nothing before the packages step has announced its files, then one total with all of them', () => {
    const { meter, tally, told, fire } = setup();
    meter.announce('checkout', 'ComfyUI', 12 * MIB);
    meter.progress('checkout', 'ComfyUI', 12 * MIB);
    meter.finish('checkout', 'ComfyUI');
    meter.announce('python', 'cpython', 20 * MIB);
    meter.settle('python');
    expect(tally.snapshot()).toBeUndefined();

    meter.announce('packages', 'torch', 1000 * MIB);
    meter.announce('packages', 'numpy', 10 * MIB);
    expect(told.filter((step) => step === 'packages')).toEqual([]);
    fire();

    expect(tally.snapshot()).toEqual({
      done: 32 * MIB,
      total: 1042 * MIB,
      open: { name: 'torch', size: 1000 * MIB },
    });
    expect(told.at(-1)).toBe('packages');
  });

  it('never lets the done fall, ends a file whole and drops the open name once every file ended', () => {
    const { meter, tally, fire } = setup();
    meter.announce('packages', 'torch', 100 * MIB);
    fire();
    meter.progress('packages', 'torch', 60 * MIB);
    meter.progress('packages', 'torch', 30 * MIB);
    expect(tally.snapshot()?.done).toBe(60 * MIB);
    meter.finish('packages', 'torch');
    expect(tally.snapshot()).toEqual({ done: 100 * MIB, total: 100 * MIB });
  });

  it('tells progress only after a step of bytes, and a step that ended with nothing announced (a warm cache) still tells', () => {
    const { meter, told, fire } = setup();
    meter.announce('packages', 'torch', 100 * MIB);
    fire();
    const before = told.length;
    meter.progress('packages', 'torch', BYTES_EVENT_STEP - 1);
    expect(told.length).toBe(before);
    meter.progress('packages', 'torch', BYTES_EVENT_STEP);
    expect(told.length).toBe(before + 1);

    const warm = setup();
    warm.meter.settle('packages');
    expect(warm.told).toEqual(['packages']);
    expect(warm.tally.snapshot()).toBeUndefined();
  });
});
