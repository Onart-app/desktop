import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { makeManualTimers, settle } from '@onart/core/testing';
import { WHEELS_KEPT_MS, wheelsFolderOf } from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeWheelsSweep } from './wheels-sweep.ts';

const DAY_MS = 86_400_000;
const LAST_USED = Date.parse('2026-10-01T09:00:00.000Z');
let home = '';

beforeEach(() => {
  mkdirSync(tmpdir(), { recursive: true });
  home = mkdtempSync(join(tmpdir(), 'wheels-sweep-'));
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true, maxRetries: 5 });
});

describe('the check of a stopped install’s wheels', () => {
  it('leaves them while an install runs, however long unused, and takes them on the daily check once it is idle', async () => {
    const wheels = wheelsFolderOf(home);
    mkdirSync(wheels, { recursive: true });
    writeFileSync(join(wheels, 'torch.whl'), 'wheel');
    utimesSync(wheels, new Date(LAST_USED), new Date(LAST_USED));
    const timers = makeManualTimers();
    const state = { now: LAST_USED + 2 * WHEELS_KEPT_MS, busy: true, removed: 0 };
    const sweep = makeWheelsSweep({
      home: () => home,
      busy: () => state.busy,
      now: () => state.now,
      timers,
      onRemoved: () => {
        state.removed += 1;
      },
      onError: () => undefined,
    });

    sweep.start(); // the first check finds an install running
    await settle();
    const whileInstalling = existsSync(wheels);
    state.busy = false;
    timers.advance(DAY_MS);
    await sweep.stop(); // waits for the check the day brought

    expect(whileInstalling).toBe(true);
    expect(existsSync(wheels)).toBe(false);
    expect(state.removed).toBe(1);
  });
});
