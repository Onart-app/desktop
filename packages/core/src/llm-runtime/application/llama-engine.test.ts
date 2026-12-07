import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeSteppedTime } from '../testing/index.ts';
import { makeManageLlamaEngine } from './llama-engine.ts';

import type { LlamaEngine } from '@onart/contracts';
import type { LlamaDisk, LlamaRunStep } from './llama-engine.ts';

/** A manager over a disk the test changes and a run it ends by hand. */
const setup = (disk: LlamaDisk, busy?: string) => {
  const state = { disk, busy };
  const published: LlamaEngine[] = [];
  const run: {
    onStep?: (step: LlamaRunStep) => void;
    signal?: AbortSignal;
    end?: (error?: Error) => void;
  } = {};
  const manage = makeManageLlamaEngine({
    clock: makeSteppedTime().clock,
    read: () => Promise.resolve(state.disk),
    busy: () => state.busy,
    publish: (status) => published.push(status),
    run: ({ signal, onStep }) =>
      new Promise<void>((resolve, reject) => {
        run.onStep = onStep;
        run.signal = signal;
        run.end = (error) => {
          if (error === undefined) {
            resolve();
          } else {
            reject(error);
          }
        };
        signal.addEventListener('abort', () => {
          reject(new AppError('CANCELLED', 'cancelled'));
        });
      }),
  });
  return { manage, state, published, run };
};

const OLD: LlamaDisk = { present: true, build: 11620, pinned: 12327 };
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('llama.cpp’s download and update', () => {
  it('accepts an update, tells each step, and ends on the new build once the run does', async () => {
    const { manage, state, published, run } = setup(OLD);

    expect(await manage.start('sync')).toMatchObject({
      state: 'updating',
      from: 11620,
      to: 12327,
      index: 0,
    });
    run.onStep?.({ step: 'unpack', index: 2, total: 4 });
    expect(await manage.status()).toMatchObject({ state: 'updating', step: 'unpack', index: 2 });
    expect(manage.running()).toBe(true);

    state.disk = { present: true, build: 12327, pinned: 12327 };
    run.end?.();
    await flush();

    expect(manage.running()).toBe(false);
    expect(published.at(-1)).toEqual({
      state: 'supplied',
      build: 12327,
      update: false,
      pinned: 12327,
    });
    expect(published.map((status) => status.state)).toContain('updating');
  });

  it('refuses while the queue has work, and while a run goes, and what has nothing to do', async () => {
    const { manage, state } = setup(OLD, 'the studio is at work');

    await expect(manage.start('sync')).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'busy' },
    });
    state.busy = undefined;
    await manage.start('sync');
    await expect(manage.start('sync')).rejects.toMatchObject({ details: { reason: 'running' } });

    const present = setup({ present: true, build: 12327, pinned: 12327 });
    expect(await present.manage.start('sync')).toMatchObject({ state: 'supplied', update: false }); // nothing to do: the status
    await expect(present.manage.start('install')).rejects.toMatchObject({
      details: { reason: 'installed' },
    });

    const own = setup({ present: true, pinned: 12327 }); // a folder the studio did not read is left as it is
    await expect(own.manage.start('sync')).rejects.toMatchObject({ details: { reason: 'own' } });
    const missing = setup({ present: false, pinned: 12327 });
    await expect(missing.manage.start('sync')).rejects.toMatchObject({
      details: { reason: 'not-installed' },
    });
  });

  it('keeps a failed run as `failed` with its typed reason and the call that retries it, until the next attempt', async () => {
    const { manage, run } = setup(OLD);
    await manage.start('sync');
    run.onStep?.({ step: 'download', index: 1, total: 4 });
    run.end?.(
      new AppError('ENGINE_SUPPLY', 'could not be reached', { details: { why: 'network' } }),
    );
    await flush();

    expect(await manage.status()).toMatchObject({
      state: 'failed',
      step: 'download',
      build: 11620,
      retry: 'sync',
      failure: { kind: 'network', way: 'retry' },
    });

    await manage.start('sync'); // the retry clears it
    expect(await manage.status()).toMatchObject({ state: 'updating' });
  });

  it('is stopped by cancel, which leaves no failure and the folder as it was', async () => {
    const { manage, run } = setup(OLD);
    await manage.start('sync');

    expect(await manage.cancel()).toMatchObject({ state: 'supplied', build: 11620, update: true });
    expect(run.signal?.aborted).toBe(true);
    expect(manage.running()).toBe(false);
  });
});
