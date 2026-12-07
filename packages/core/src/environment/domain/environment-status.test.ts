import { describe, expect, it } from 'vitest';

import {
  diskStatus,
  installingFrom,
  PROGRESS_GAP_MS,
  shouldPublish,
  STARTING,
} from './environment-status.ts';

import type { InstallBytes } from '@onart/contracts';
import type {
  InstalledEnvironment,
  InstallingStatus,
  InstallProgress,
  ShippedEnvironment,
} from './environment-status.ts';

const OLD = 'a'.repeat(64);
const NEW = 'b'.repeat(64);
const COMMIT = '1'.repeat(40);

const record = (over: Partial<InstalledEnvironment> = {}): InstalledEnvironment => ({
  version: 'v0.40.0',
  commit: COMMIT,
  packs: [],
  lock: OLD,
  ...over,
});

const pins = (over: Partial<ShippedEnvironment> = {}): ShippedEnvironment => ({
  version: 'v0.40.0',
  commit: COMMIT,
  lock: OLD,
  packs: [],
  ...over,
});

const event = (step: string, index: number, line?: string): InstallProgress => ({
  step,
  index,
  total: 10,
  label: `heading of ${step}`,
  state: 'running',
  ...(line === undefined ? {} : { line }),
});

describe('diskStatus', () => {
  it('reads "not installed" without a record', () => {
    expect(diskStatus(undefined, pins())).toEqual({ state: 'not-installed' });
  });

  it('reads "installed" when the commit, the lock and the packs agree or the app pins none', () => {
    const expected = { state: 'installed', version: 'v0.40.0', lock: OLD };
    expect(diskStatus(record(), pins())).toEqual(expected);
    expect(diskStatus(record(), undefined)).toEqual(expected);
  });

  it('reads "needs sync" for a ComfyUI commit that moved with the same lock (a checkout behind its packages), and says which', () => {
    expect(diskStatus(record(), pins({ version: 'v0.44.2', commit: '2'.repeat(40) }))).toEqual({
      state: 'needs-sync',
      version: 'v0.40.0',
      lock: OLD,
      shippedLock: OLD,
      which: ['comfyui'],
      to: 'v0.44.2',
    });
  });

  it('names every part behind, in the order ComfyUI, packages, pack', () => {
    const status = diskStatus(
      record(),
      pins({ commit: '2'.repeat(40), lock: NEW, packs: [{ name: 'GGUF', commit: 'c' }] }),
    );
    expect(status).toMatchObject({ state: 'needs-sync', which: ['comfyui', 'packages', 'pack'] });
  });

  it('reads a pack behind alone, and a record from before the packs as behind a pinned one', () => {
    const pack = { name: 'GGUF', commit: 'c' };
    expect(diskStatus(record(), pins({ packs: [pack] }))).toMatchObject({ which: ['pack'] });
    expect(diskStatus(record({ packs: [pack] }), pins({ packs: [pack] })).state).toBe('installed');
  });
});

describe('installingFrom', () => {
  it('starts a step without a note and replaces the note within a step', () => {
    const first = installingFrom(event('checkout', 3), STARTING);
    expect(first).toEqual({
      state: 'installing',
      step: 'checkout',
      index: 3,
      total: 10,
      label: 'heading of checkout',
    });
    const noted = installingFrom(event('checkout', 3, '> git fetch'), first);
    expect(noted.note).toBe('> git fetch');
    expect(installingFrom(event('checkout', 3), noted).note).toBe('> git fetch');
    expect(installingFrom(event('python', 4), noted).note).toBeUndefined();
  });

  it("carries uv's summary as a fact and drops it with the step", () => {
    const first = installingFrom(event('packages', 7), STARTING);
    const counted = installingFrom(
      {
        ...event('packages', 7, 'Installed 93 packages in 2s'),
        uv: { phase: 'Installed', count: 93 },
      },
      first,
    );
    expect(counted.uv).toEqual({ phase: 'Installed', count: 93 });
    expect(installingFrom(event('packages', 7), counted).uv).toEqual({
      phase: 'Installed',
      count: 93,
    });
    expect(installingFrom(event('model-paths', 8), counted).uv).toBeUndefined();
  });
});

describe('installingFrom: bytes', () => {
  const event = (step: string, index: number, bytes?: InstallBytes): InstallProgress => ({
    step,
    index,
    total: 11,
    label: step,
    state: 'running',
    ...(bytes === undefined ? {} : { bytes }),
  });

  it('carries the run’s bytes over a new step and never lets either figure fall', () => {
    // a recorded run: the sources, the Python build, the packages announced, a late event that lags behind
    const run: InstallProgress[] = [
      event('checkout', 3, { done: 10, total: 100 }),
      event('python', 4),
      event('packages', 7, { done: 60, total: 900, open: { name: 'torch', size: 800 } }),
      event('packages', 7, { done: 40, total: 700 }),
      event('torch', 9),
    ];
    let status: InstallingStatus = STARTING;
    const seen = run.map((one) => {
      status = installingFrom(one, status);
      return status.bytes;
    });

    expect(seen.map((bytes) => bytes?.done)).toEqual([10, 10, 60, 60, 60]);
    expect(seen.map((bytes) => bytes?.total)).toEqual([100, 100, 900, 900, 900]);
    expect(seen[1]?.open).toBeUndefined();
  });

  it('tells a change of bytes of the same step once the gap passed', () => {
    const base = installingFrom(event('packages', 7, { done: 1, total: 9 }), STARTING);
    const next = installingFrom(event('packages', 7, { done: 2, total: 9 }), base);
    const last = { status: base, at: 1_000 };
    expect(shouldPublish(last, next, 1_000 + PROGRESS_GAP_MS - 1)).toBe(false);
    expect(shouldPublish(last, next, 1_000 + PROGRESS_GAP_MS)).toBe(true);
  });
});

describe('shouldPublish', () => {
  const at = (step: string, note?: string): InstallingStatus => ({
    ...installingFrom(event(step, 1), STARTING),
    ...(note === undefined ? {} : { note }),
  });

  it('publishes the first state and every new step at once', () => {
    expect(shouldPublish(undefined, at('checkout'), 0)).toBe(true);
    expect(shouldPublish({ status: at('checkout'), at: 100 }, at('python'), 101)).toBe(true);
  });

  it('holds back a changed note until the gap passed, and an unchanged one always', () => {
    const last = { status: at('packages', 'one'), at: 1000 };
    expect(shouldPublish(last, at('packages', 'two'), 1000 + PROGRESS_GAP_MS - 1)).toBe(false);
    expect(shouldPublish(last, at('packages', 'two'), 1000 + PROGRESS_GAP_MS)).toBe(true);
    expect(shouldPublish(last, at('packages', 'one'), 1000 + PROGRESS_GAP_MS * 4)).toBe(false);
  });

  it('publishes a download announced or ended at once, and holds back only the count of bytes done', () => {
    const open = { name: 'torch', size: 900 };
    const base: InstallingStatus = { ...at('packages'), bytes: { done: 0, total: 1000, open } };
    const last = { status: base, at: 1000 };
    const soon = 1000 + PROGRESS_GAP_MS - 1;
    const more = { ...base, bytes: { done: 50, total: 1000, open } };
    expect(shouldPublish(last, more, soon)).toBe(false);
    const announced = { ...base, bytes: { done: 0, total: 1500, open } };
    expect(shouldPublish(last, announced, soon)).toBe(true);
    const ended = { ...base, bytes: { done: 950, total: 1000 } };
    expect(shouldPublish(last, ended, soon)).toBe(true);
  });

  it('holds back a changed uv summary the same way', () => {
    const base = at('packages', 'n');
    const installed = { ...base, uv: { phase: 'Installed', count: 93 } };
    const last = { status: { ...base, uv: { phase: 'Prepared', count: 93 } }, at: 1000 };
    expect(shouldPublish(last, installed, 1000 + PROGRESS_GAP_MS - 1)).toBe(false);
    expect(shouldPublish(last, installed, 1000 + PROGRESS_GAP_MS)).toBe(true);
  });
});
