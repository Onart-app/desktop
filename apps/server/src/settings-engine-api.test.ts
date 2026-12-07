/**
 * `settings.set` for the `engine` section: the extra start flags of ComfyUI. On a studio started on port 0 with its own data dir:
 * the words stored as given and forgotten by `[]`, the refusals through the real API (nothing written), the flags the installed
 * engine does not list judged against its parser, a change telling the engine slot, and the slot leaving an engine that holds a
 * model alone (a setting unloads nothing).
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { parseEngineFlagNames } from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { engineFolderHooks } from './environment.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { buildSettings } from './settings.ts';
import { noGpu } from './testing/no-gpu.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

import type { StudioApp } from './create-app.ts';
import type { ManageEnvironment, EventBus, Scheduler } from '@onart/core';
import type { EngineSetup } from './engines.ts';

let dataDir: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-engine-flags-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

const configFile = (): Record<string, unknown> => {
  const file = join(dataDir, 'config.json');
  return existsSync(file)
    ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>)
    : {};
};

describe('settings.set engine.flags through the real API', () => {
  const start = async () => {
    const app = createApp(await loadConfig({ dataDir, port: 0 }), { gpu: noGpu });
    apps.push(app);
    return clientFor((await app.start()).url);
  };

  it('stores the words as given, keeps the other sections, and forgets them with an empty list', async () => {
    const client = await start();
    await client.settings.set({ previews: { sharp: true } });

    const set = await client.settings.set({
      engine: { flags: ['--lowvram', '--vram-headroom', '2'] },
    });

    expect(set.engine).toEqual({
      flags: ['--lowvram', '--vram-headroom', '2'],
      pending: false,
      dropped: [],
      local: true,
    });
    expect(configFile()).toMatchObject({
      engine: { flags: ['--lowvram', '--vram-headroom', '2'] },
      previews: { sharp: true },
    });
    expect((await client.settings.get()).engine?.flags).toEqual([
      '--lowvram',
      '--vram-headroom',
      '2',
    ]);

    await client.settings.set({ engine: { flags: [] } });

    expect(configFile()).not.toHaveProperty('engine');
    expect(configFile()).toMatchObject({ previews: { sharp: true } });
  });

  it.each([
    ['--port', 'managed'],
    ['--enable-dynamic-vram', 'studio'],
    ['-h', 'not-a-flag'],
  ])('refuses %s as %s and writes nothing', async (flag, reason) => {
    const client = await start();
    await client.settings.set({ engine: { flags: ['--cpu'] } });

    const refused = await refusalOf(client.settings.set({ engine: { flags: ['--cpu', flag] } }));

    expect(refused).toMatchObject({
      code: 'INVALID_INPUT',
      data: { key: 'engine.flags', reason, flag },
    });
    expect(configFile().engine).toEqual({ flags: ['--cpu'] });
  });
});

describe('settings.set engine.flags with an engine slot', () => {
  const store = async () =>
    buildSettings(
      await loadConfig({ dataDir, port: 0 }),
      { publish: vi.fn() } as unknown as EventBus,
      { layout: runtimeLayout() },
    );

  it('refuses a flag the installed engine does not list, tells the slot of a change, and shows what runs on other flags', async () => {
    const settings = await store();
    let started: readonly string[] | null = ['--cpu'];
    const changed = vi.fn(() => Promise.resolve());
    settings.bindEngine({
      busy: () => undefined,
      changed: () => Promise.resolve(),
      flags: {
        known: () =>
          parseEngineFlagNames(
            'parser.add_argument("--cpu", action="store_true", help="a")\nparser.add_argument("--lowvram", action="store_true", help="b")',
          ),
        started: () => started,
        changed,
      },
    });

    await expect(settings.set({ engine: { flags: ['--no-such'] } })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      details: { key: 'engine.flags', reason: 'unknown', flag: '--no-such' },
    });
    expect(changed).not.toHaveBeenCalled();
    expect(configFile()).not.toHaveProperty('engine');

    const after = await settings.set({ engine: { flags: ['--lowvram'] } });

    expect(changed).toHaveBeenCalledTimes(1);
    expect(after.engine).toEqual({
      flags: ['--lowvram'],
      pending: true,
      dropped: [],
      local: true,
    });

    started = ['--lowvram']; // the engine took them at its next start
    expect(settings.get().engine?.pending).toBe(false);
  });
});

describe('a change of the engine flags and a running engine', () => {
  /** The hooks over a fake slot that runs on `--cpu`, a scheduler that answers `stop`, and an engine that holds or not. */
  const hooksOver = (options: {
    running: boolean;
    holds: boolean | 'unreadable';
    stop?: () => Promise<unknown>;
  }) => {
    const stopEngines = vi.fn(options.stop ?? (() => Promise.resolve([])));
    const stopEnginesIf = async (allowed: () => Promise<boolean>): Promise<unknown> =>
      (await allowed()) ? stopEngines() : [];
    const hooks = engineFolderHooks({} as ManageEnvironment, {
      setup: {
        comfy: {
          flags: () => ({
            known: () => undefined,
            started: () => (options.running ? ['--cpu'] : null),
          }),
        },
      } as unknown as EngineSetup,
      scheduler: { stopEnginesIf } as unknown as Scheduler,
      bus: {} as EventBus,
      log: { child: () => ({ info: vi.fn(), error: vi.fn() }) } as never,
      engineHolds: () =>
        options.holds === 'unreadable'
          ? Promise.reject(new Error('no answer'))
          : Promise.resolve(options.holds),
      settings: { config: () => ({ paths: {} }) } as never,
      layout: {} as never,
    });
    return { flags: hooks.flags, stopEngines };
  };

  it.each([
    ['stops an engine that holds no model', { running: true, holds: false }, 1],
    ['leaves an engine that holds a model', { running: true, holds: true }, 0],
    ['leaves an engine it cannot read', { running: true, holds: 'unreadable' as const }, 0],
    ['leaves a stopped engine to its next start', { running: false, holds: false }, 0],
  ])('%s', async (_name, options, stops) => {
    const { flags, stopEngines } = hooksOver(options);

    await flags?.changed();

    expect(stopEngines).toHaveBeenCalledTimes(stops);
  });

  it('goes on when a job keeps the engine busy', async () => {
    const { flags, stopEngines } = hooksOver({
      running: true,
      holds: false,
      stop: () => Promise.reject(new AppError('CONFLICT', 'a job runs')),
    });

    await expect(flags?.changed()).resolves.toBeUndefined();
    expect(stopEngines).toHaveBeenCalledTimes(1);
  });
});

describe('a settings write never waits for the engine to take new flags', () => {
  it('answers and publishes at once while the engine’s act waits behind work, and publishes again when it is over', async () => {
    const publish = vi.fn();
    const settings = buildSettings(
      await loadConfig({ dataDir, port: 0 }),
      { publish } as unknown as EventBus,
      { layout: runtimeLayout() },
    );
    let started: readonly string[] | null = ['--cpu'];
    let finish: () => void = () => undefined;
    const behindWork = new Promise<void>((resolve) => {
      finish = resolve;
    });
    settings.bindEngine({
      busy: () => undefined,
      changed: () => Promise.resolve(),
      flags: {
        known: () => undefined,
        started: () => started,
        changed: async () => {
          await behindWork; // a helper call holds the lane
          started = null;
        },
      },
    });

    const first = await settings.set({ engine: { flags: ['--lowvram'] } });
    const next = await settings.set({ previews: { sharp: true } }); // queued behind the first write: it must not wait either

    expect(first.engine?.pending).toBe(true);
    expect(next.previews?.sharp).toBe(true);
    const publishedBefore = publish.mock.calls.length;

    finish();
    await waitFor(
      () => publish.mock.calls.length > publishedBefore,
      'the settings to be published again',
    );

    expect(settings.get().engine?.pending).toBe(false);
  });

  it('a failed act is logged and the write stands', async () => {
    const error = vi.fn();
    const settings = buildSettings(
      await loadConfig({ dataDir, port: 0 }),
      { publish: vi.fn() } as unknown as EventBus,
      { layout: runtimeLayout(), log: { error } as never },
    );
    settings.bindEngine({
      busy: () => undefined,
      changed: () => Promise.resolve(),
      flags: {
        known: () => undefined,
        started: () => ['--cpu'],
        changed: () => Promise.reject(new Error('the engine did not stop')),
      },
    });

    await settings.set({ engine: { flags: ['--lowvram'] } });
    await waitFor(() => error.mock.calls.length > 0, 'the failure to be logged');

    expect(configFile().engine).toEqual({ flags: ['--lowvram'] });
  });
});

describe('the late announcement of the engine’s flags', () => {
  it('logs a publish that throws after the act instead of leaving it unhandled', async () => {
    const error = vi.fn();
    let calls = 0;
    const settings = buildSettings(
      await loadConfig({ dataDir, port: 0 }),
      {
        publish: () => {
          calls += 1;
          if (calls > 1) {
            throw new Error('the bus is closed');
          }
        },
      } as unknown as EventBus,
      { layout: runtimeLayout(), log: { error } as never },
    );
    settings.bindEngine({
      busy: () => undefined,
      changed: () => Promise.resolve(),
      flags: { known: () => undefined, started: () => ['--cpu'], changed: () => Promise.resolve() },
    });

    await settings.set({ engine: { flags: ['--lowvram'] } });
    await waitFor(() => error.mock.calls.length > 0, 'the failed announcement to be logged');
    expect(settings.get().engine?.flags).toEqual(['--lowvram']);
  });
});
