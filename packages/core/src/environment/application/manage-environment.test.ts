import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { settle } from '../../testing/index.ts';
import {
  checks,
  failure,
  gate,
  gated,
  harness,
  NEW,
  OLD,
  RECORD,
  step,
} from '../testing/harness.ts';

import type { Script } from '../testing/harness.ts';

describe('environment: install', () => {
  it('goes from "not installed" through the steps to "installed", publishing as it goes', async () => {
    const open = gate();
    const { environment, calls, statuses } = harness(gated(open.promise), { shipped: OLD });
    expect(await environment.status()).toEqual({ state: 'not-installed' });

    const started = await environment.install();
    expect(started).toMatchObject({ state: 'installing', step: 'checkout', index: 2, total: 3 });
    expect(await environment.status()).toEqual(started);
    expect(calls).toEqual(['suspend', 'install']);

    open.resolve();
    await settle();
    expect(await environment.status()).toEqual({
      state: 'installed',
      version: 'v0.40.0',
      lock: OLD,
    });
    expect(calls).toEqual(['suspend', 'install', 'resume']);
    expect(statuses().map((status) => status.state)).toEqual([
      'installing',
      'installing',
      'installing',
      'installed',
    ]);
    expect(statuses().at(-1)).toEqual({ state: 'installed', version: 'v0.40.0', lock: OLD });
  });

  it('throttles the notes of one step but never a new step', async () => {
    const open = gate();
    const { environment, clock, statuses } = harness(async (run, disk) => {
      checks(run);
      run.onStep(step('packages', 2, 'running'));
      run.onStep(step('packages', 2, 'running', 'Resolved 93 packages'));
      clock.set('2026-10-17T08:00:00.200Z');
      run.onStep(step('packages', 2, 'running', 'Prepared 93 packages'));
      clock.set('2026-10-17T08:00:00.700Z');
      run.onStep(step('packages', 2, 'running', 'Installed 93 packages'));
      run.onStep(step('record', 3, 'running'));
      await open.promise;
      disk.installed = RECORD;
    });
    await environment.install();
    const notes = statuses().map((status) => (status.state === 'installing' ? status.note : '-'));
    // the checks (accepted), packages, packages after the gap, record
    expect(notes).toEqual(['git version 2.52', undefined, 'Installed 93 packages', undefined]);
    open.resolve();
    await settle();
    expect((await environment.status()).state).toBe('installed');
  });

  it('refuses a second install while one runs, also two at the same moment', async () => {
    const open = gate();
    const { environment, calls } = harness(gated(open.promise));
    const results = await Promise.allSettled([environment.install(), environment.install()]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected && (rejected.reason as AppError).code).toBe('CONFLICT');
    expect(calls.filter((call) => call === 'install')).toHaveLength(1);
    const again = await failure(environment.install());
    expect(again.code).toBe('CONFLICT');
    expect(again.details).toEqual({ reason: 'running' });
    open.resolve();
    await settle();
    expect((await environment.status()).state).toBe('installed');
  });

  it('refuses while the engine runs or a job waits, before it touches anything', async () => {
    const { environment, calls, state, statuses } = harness(() => Promise.resolve());
    state.busy = 'the engine is running: stop it first';
    const error = await failure(environment.install());
    expect(error).toMatchObject({
      code: 'CONFLICT',
      message: 'the engine is running: stop it first',
    });
    expect(error.details).toEqual({ reason: 'busy' });
    expect(calls).toEqual([]);
    expect(statuses()).toEqual([]);
    expect(await environment.status()).toEqual({ state: 'not-installed' });
    state.busy = undefined;
    expect((await failure(environment.sync())).code).toBe('CONFLICT');
  });

  it('hands a refusal of the checks to the caller: no events, not "failed", the slot is back', async () => {
    const { environment, calls, statuses } = harness((run) => {
      run.onStep(step('preflight', 1, 'running', 'git: NOT FOUND'));
      run.onStep(step('preflight', 1, 'failed', 'git is not on PATH'));
      return Promise.reject(new AppError('INVALID_INPUT', 'git is not on PATH'));
    });
    const error = await failure(environment.install());
    expect(error).toMatchObject({ code: 'INVALID_INPUT', message: 'git is not on PATH' });
    expect(calls).toEqual(['suspend', 'install', 'resume']);
    expect(statuses()).toEqual([]);
    expect(await environment.status()).toEqual({ state: 'not-installed' });
  });

  it('refuses an install over an installed environment and points a stale lock to sync', async () => {
    const same = harness(() => Promise.resolve(), { installed: RECORD });
    expect((await failure(same.environment.install())).details).toEqual({ reason: 'installed' });
    const stale = harness(() => Promise.resolve(), { installed: RECORD, shipped: NEW });
    expect(await failure(stale.environment.install())).toMatchObject({
      code: 'CONFLICT',
      message: expect.stringContaining('sync') as string,
    });
    expect(stale.calls).toEqual([]);
  });
});

describe('environment: a changed lock', () => {
  it('reads "needs sync", then a sync brings it to "installed"', async () => {
    const { environment, disk, calls, statuses } = harness(
      (run, state) => {
        checks(run);
        run.onStep(step('packages', 2, 'running'));
        state.installed = { ...RECORD, lock: NEW };
        return Promise.resolve();
      },
      { installed: RECORD, shipped: NEW },
    );
    expect(await environment.status()).toMatchObject({
      state: 'needs-sync',
      version: 'v0.40.0',
      lock: OLD,
      shippedLock: NEW,
      which: ['packages'],
    });
    await environment.sync();
    await settle();
    expect(await environment.status()).toEqual({
      state: 'installed',
      version: 'v0.40.0',
      lock: NEW,
    });
    expect(disk.installed?.lock).toBe(NEW);
    expect(calls).toEqual(['suspend', 'install', 'resume']);
    expect(statuses().at(-1)?.state).toBe('installed');
  });

  it('does nothing when nothing differs, and refuses when nothing is installed', async () => {
    const synced = harness(() => Promise.resolve(), { installed: RECORD });
    expect(await synced.environment.sync()).toEqual({
      state: 'installed',
      version: RECORD.version,
      lock: OLD,
    });
    expect(synced.calls).toEqual([]);
    const empty = harness(() => Promise.resolve());
    expect((await failure(empty.environment.sync())).details).toEqual({ reason: 'not-installed' });
  });
});

describe('environment: cancel', () => {
  /** An installer that stops the way the real one does: on abort it rejects `CANCELLED`. */
  const abortable: Script = (run) => {
    checks(run);
    run.onStep(step('packages', 2, 'running'));
    return new Promise<void>((_resolve, reject) => {
      run.signal.addEventListener(
        'abort',
        () => {
          reject(new AppError('CANCELLED', 'the engine install was cancelled'));
        },
        { once: true },
      );
    });
  };

  it('aborts the run and leaves "not installed"', async () => {
    const { environment, calls, statuses, state } = harness(abortable);
    await environment.install();
    const after = await environment.cancel();
    expect(after).toEqual({ state: 'not-installed' });
    expect(calls).toEqual(['suspend', 'install', 'resume']);
    expect(statuses().at(-1)).toEqual({ state: 'not-installed' });
    expect(state.failures).toEqual([]);
    expect(await environment.cancel()).toEqual({ state: 'not-installed' });
  });

  it('can start again afterwards', async () => {
    const { environment, calls } = harness(abortable);
    await environment.install();
    await environment.cancel();
    await environment.install();
    expect(calls.filter((call) => call === 'install')).toHaveLength(2);
    await environment.cancel();
  });

  it('cancels a run before its checks end: the install call gets CANCELLED', async () => {
    const { environment, statuses } = harness((run) => {
      run.onStep(step('preflight', 1, 'running'));
      return new Promise<void>((_resolve, reject) => {
        run.signal.addEventListener('abort', () => {
          reject(new AppError('CANCELLED', 'cancelled'));
        });
      });
    });
    const install = environment.install();
    const settled = failure(install);
    await settle();
    expect((await environment.status()).state).toBe('installing');
    expect(await environment.cancel()).toEqual({ state: 'not-installed' });
    expect((await settled).code).toBe('CANCELLED');
    expect(statuses()).toEqual([]);
  });
});

describe('environment: a failed run', () => {
  const failing: Script = (run) => {
    checks(run);
    run.onStep(step('packages', 2, 'running'));
    return Promise.reject(new AppError('ENGINE_FAILED', 'uv pip sync failed, exit code 2'));
  };

  const FAILED = {
    state: 'failed',
    reason: 'uv pip sync failed, exit code 2',
    step: 'packages',
    failure: { kind: 'other', way: 'retry' },
  } as const;

  it('reads "failed" with the reason until the next attempt', async () => {
    const { environment, state, statuses, calls } = harness(failing);
    await environment.install();
    await settle();
    expect(await environment.status()).toEqual({ ...FAILED, retry: 'install' });
    expect(statuses().at(-1)).toEqual({ ...FAILED, retry: 'install' });
    expect(state.failures).toHaveLength(1);
    expect(calls).toEqual(['suspend', 'install', 'resume']);
    await environment.install();
    await settle();
    expect((await environment.status()).state).toBe('failed');
    expect(calls.filter((call) => call === 'install')).toHaveLength(2);
  });

  it('carries the typed cause the installer named, and the way out that belongs to it', async () => {
    const { environment } = harness((run) => {
      checks(run);
      run.onStep(step('packages', 2, 'running'));
      return Promise.reject(
        new AppError('ENGINE_FAILED', 'uv failed', {
          details: { kind: 'other', why: 'disk-full', step: 'packages' },
        }),
      );
    });
    await environment.install();
    await settle();
    expect(await environment.status()).toMatchObject({
      failure: { kind: 'disk-full', way: 'free-space' },
    });
  });

  it('reads "failed" when a sync is refused before it changed anything, and the retry is a sync', async () => {
    const { environment, calls } = harness(failing, { installed: RECORD, shipped: NEW });
    await environment.sync();
    await settle();
    expect(await environment.status()).toEqual({ ...FAILED, version: 'v0.40.0', retry: 'sync' });

    await environment.sync();
    await settle();
    expect(calls.filter((call) => call === 'install')).toHaveLength(2);
  });

  it('retries a failed install as an install: a sync of nothing is refused', async () => {
    const { environment } = harness(failing);
    await environment.install();
    await settle();
    expect(await environment.status()).toMatchObject({ retry: 'install' });
    expect((await failure(environment.sync())).details).toEqual({ reason: 'not-installed' });
  });

  it('reads a reload that fails after a good run as "failed", and a sync puts the engine back', async () => {
    const { environment, state, calls } = harness((run, disk) => {
      checks(run);
      disk.installed = RECORD;
      return Promise.resolve();
    });
    state.failResume = true;
    await environment.install();
    await settle();
    expect(state.failures).toHaveLength(1);
    expect(await environment.status()).toMatchObject({
      state: 'failed',
      version: 'v0.40.0',
      retry: 'sync',
      failure: { kind: 'engine-load', way: 'retry' },
    });

    state.failResume = false;
    await environment.sync();
    await settle();
    expect((await environment.status()).state).toBe('installed');
    expect(calls.filter((call) => call === 'resume')).toHaveLength(2);
  });
});

describe('environment: stop', () => {
  it('aborts a run, waits for it and publishes nothing more', async () => {
    const { environment, calls, statuses } = harness((run) => {
      checks(run);
      return new Promise<void>((_resolve, reject) => {
        run.signal.addEventListener('abort', () => {
          reject(new AppError('CANCELLED', 'cancelled'));
        });
      });
    });
    await environment.install();
    const before = statuses().length;
    await environment.stop();
    expect(statuses()).toHaveLength(before);
    expect(calls).toEqual(['suspend', 'install']);
    expect((await failure(environment.install())).details).toEqual({ reason: 'stopping' });
  });
});
