import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { settle } from '../../testing/index.ts';
import { checks, harness, NEW, OLD, PINNED, RECORD, step } from '../testing/harness.ts';

describe('environment: a pinned ComfyUI or pack that moved', () => {
  const MOVED = { version: 'v0.44.2', commit: PINNED };

  it('reads "needs sync" for an engine behind on its ComfyUI commit with the same lock, and says which', async () => {
    const { environment } = harness(() => Promise.resolve(), {
      installed: RECORD,
      pinned: MOVED,
    });

    expect(await environment.status()).toEqual({
      state: 'needs-sync',
      version: 'v0.40.0',
      lock: OLD,
      shippedLock: OLD,
      which: ['comfyui'],
      to: 'v0.44.2',
    });
  });

  it('builds beside, switches before the slot is put back, and ends naming what moved', async () => {
    const { environment, calls, statuses, disk } = harness(
      (run) => {
        checks(run);
        run.onStep(step('record', 3, 'running'));
        return Promise.resolve({
          adopt: () => {
            calls.push('adopt');
            disk.installed = {
              ...RECORD,
              version: 'v0.44.2',
              commit: PINNED,
              lock: NEW,
              packs: [{ name: 'GGUF', commit: 'c' }],
            };
            return Promise.resolve();
          },
        });
      },
      {
        installed: RECORD,
        shipped: NEW,
        pinned: { ...MOVED, packs: [{ name: 'GGUF', commit: 'c' }] },
      },
    );

    await environment.sync();
    await settle();

    expect(calls).toEqual(['suspend', 'install', 'adopt', 'resume']);
    expect(statuses().at(-1)).toEqual({
      state: 'installed',
      version: 'v0.44.2',
      lock: NEW,
      updated: { which: ['comfyui', 'packages', 'pack'], from: 'v0.40.0', to: 'v0.44.2' },
    });
  });

  it('adds a pinned pack the engine lacks in place: no build beside, no switch, and the end names the pack', async () => {
    const { environment, calls, statuses, disk } = harness(
      (run) => {
        checks(run);
        expect(run.aside).toBe(false);
        disk.installed = { ...RECORD, packs: [{ name: 'GGUF', commit: 'c' }] };
        return Promise.resolve(undefined);
      },
      { installed: RECORD, pinned: { packs: [{ name: 'GGUF', commit: 'c' }] } },
    );

    await environment.sync();
    await settle();

    expect(calls).toEqual(['suspend', 'install', 'resume']);
    expect(statuses().at(-1)).toMatchObject({ state: 'installed', updated: { which: ['pack'] } });
  });

  it('builds beside when a recorded pack moved to another commit, though the pack is all that differs', async () => {
    const asides: boolean[] = [];
    const { environment } = harness(
      (run) => {
        asides.push(run.aside);
        checks(run);
        return Promise.resolve(undefined);
      },
      {
        installed: { ...RECORD, packs: [{ name: 'GGUF', commit: 'c' }] },
        pinned: { packs: [{ name: 'GGUF', commit: 'd' }] },
      },
    );

    await environment.sync();
    await settle();

    expect(asides).toEqual([true]);
  });

  it('keeps the engine in use when the switch fails: failed, the old record stands, the slot is back', async () => {
    const { environment, calls, state } = harness(
      (run) => {
        checks(run);
        return Promise.resolve({
          adopt: () => Promise.reject(new AppError('INTERNAL', 'config.json could not be written')),
        });
      },
      { installed: RECORD, pinned: MOVED },
    );

    await environment.sync();
    await settle();

    expect(calls).toEqual(['suspend', 'install', 'resume']);
    expect(state.failures).toHaveLength(1);
    expect(await environment.status()).toMatchObject({
      state: 'failed',
      version: 'v0.40.0',
      retry: 'sync',
    });
  });
});

describe('environment: the engine follows the pin with no press', () => {
  const MOVED = { version: 'v0.44.2', commit: PINNED };
  const updated =
    (disk: { installed: typeof RECORD | undefined }) => (run: Parameters<typeof checks>[0]) => {
      checks(run);
      disk.installed = { ...RECORD, version: 'v0.44.2', commit: PINNED };
      return Promise.resolve(undefined);
    };

  it('installs nothing when no engine is installed', async () => {
    const { environment, calls } = harness(() => Promise.resolve(), { shipped: NEW });

    expect(await environment.follow()).toBe('done');
    await settle();

    expect(calls).toEqual([]);
    expect(await environment.status()).toMatchObject({ state: 'not-installed' });
  });

  it('waits while work or a live engine holds it, then updates once the studio is quiet', async () => {
    const { environment, calls, state, disk, statuses } = harness((run) => updated(disk)(run), {
      installed: RECORD,
      pinned: MOVED,
    });
    state.busy = 'a job runs';

    expect(await environment.follow()).toBe('waiting');
    expect(calls).toEqual([]);

    state.busy = undefined;
    expect(await environment.follow()).toBe('done');
    await settle();

    expect(calls).toEqual(['suspend', 'install', 'resume']);
    expect(statuses().at(-1)).toMatchObject({ state: 'installed', version: 'v0.44.2' });
  });

  it('keeps the old engine on a failed build and makes no second attempt by itself', async () => {
    const { environment, calls, state } = harness(
      (run) => {
        checks(run);
        return Promise.reject(new AppError('INTERNAL', 'the build failed'));
      },
      { installed: RECORD, pinned: MOVED },
    );

    expect(await environment.follow()).toBe('done');
    await settle();
    expect(await environment.follow()).toBe('done');
    await settle();

    expect(calls.filter((call) => call === 'install')).toHaveLength(1);
    expect(state.failures).toHaveLength(1);
    expect(await environment.status()).toMatchObject({
      state: 'failed',
      version: 'v0.40.0',
      retry: 'sync',
    });
  });
});
