/**
 * The studio's memory ceilings (`memory.ramCapMb`, `memory.vramCapMb`) on the server's side: the engine starts with the rest of the card
 * reserved and its RAM cache within the RAM ceiling, a change tells the engine slot (an idle engine is stopped there, one with a job
 * waits for its next start, as with its flags), and an absent key is the PC's whole amount.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { HARDWARE_CLASSES, fakeHardwareProbe } from '@onart/core/testing';
import { parseEngineFlagNames, readEngineInstall } from '@onart/infra';
import { makeSandbox, writeFakeEngineHome } from '@onart/infra/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadConfig } from './config.ts';
import { comfySupervisorOptions, defaultEngineSetup } from './engines.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { buildSettings } from './settings.ts';
import { startEnvironmentStudio } from './testing/environment-studio.ts';

import type { StudioApp } from './create-app.ts';
import type { EngineSetupFactory } from './engines.ts';
import type { StudioConfig } from './config.ts';
import type { EventBus } from '@onart/core';

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-memory-caps-'));
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

const configFile = (): { memory?: Record<string, unknown> } => {
  const file = join(dataDir, 'config.json');
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as object) : {};
};

describe('the engine’s start flags and the memory ceilings', () => {
  const spawnWith = (
    memory: { caps: { ramMb: number | null; vramMb: number | null } },
    lead: { flags: string[]; known?: string } = { flags: ['--lowvram'] },
  ) => {
    const config = { paths: {}, loras: {}, engine: { flags: lead.flags } };
    const log = { child: () => ({ warn: vi.fn() }) };
    const options = comfySupervisorOptions(
      {
        dataDir,
        firstPort: 9341,
        onState: () => undefined,
        log,
        config: config as unknown as StudioConfig,
        memory: () => ({
          caps: memory.caps,
          totals: { ramMb: 65_536, vramMb: 24_576 },
        }),
      } as unknown as Parameters<EngineSetupFactory>[0],
      {
        home: dataDir,
        modelPaths: join(dataDir, 'm.yaml'),
        torch: { build: 'cu130', device: 'cuda' },
      } as unknown as Parameters<typeof comfySupervisorOptions>[1],
      {
        known: lead.known === undefined ? undefined : parseEngineFlagNames(lead.known),
        started: null,
      },
    );
    return typeof options.extraArgs === 'function' ? options.extraArgs() : [];
  };

  it('reserves the rest of the card and bounds the RAM cache, before the user’s own flags', () => {
    const args = spawnWith({ caps: { ramMb: 16_384, vramMb: 12_288 } });
    expect(args).toEqual(expect.arrayContaining(['--reserve-vram', '12', '--cache-ram', '48']));
    expect(args.indexOf('--reserve-vram')).toBeLessThan(args.indexOf('--lowvram'));
  });

  it('leaves the RAM cache flag out when the user’s own flags chose another cache, so the parser never meets two', () => {
    const known = [
      'cache_group = parser.add_mutually_exclusive_group()',
      'cache_group.add_argument("--cache-ram", nargs="*", type=float, help="a")',
      'cache_group.add_argument("--cache-none", action="store_true", help="b")',
      'parser.add_argument("--reserve-vram", type=float, help="c")',
    ].join('\n');
    const args = spawnWith(
      { caps: { ramMb: 16_384, vramMb: 12_288 } },
      { flags: ['--cache-none'], known },
    );
    expect(args).not.toContain('--cache-ram');
    expect(args).toEqual(expect.arrayContaining(['--reserve-vram', '12', '--cache-none']));
  });

  it('adds none while both ceilings are the PC’s whole amount', () => {
    const args = spawnWith({ caps: { ramMb: null, vramMb: null } });
    expect(args).not.toContain('--reserve-vram');
    expect(args).not.toContain('--cache-ram');
  });
});

describe('the engine’s first start, before any GPU reading', () => {
  it('reserves the card’s rest from the hardware check’s total when the probe has no reading', async () => {
    const box = makeSandbox();
    const apps: StudioApp[] = [];
    try {
      await writeFakeEngineHome(box.home);
      let context: Parameters<EngineSetupFactory>[0] | undefined;
      const engines: EngineSetupFactory = (given) => {
        context = given;
        return defaultEngineSetup(given);
      };
      const { client } = await startEnvironmentStudio(
        { dataDir, box, apps },
        {
          engines,
          hardware: { probe: fakeHardwareProbe(HARDWARE_CLASSES.nvidia12), refreshWindowMs: 0 },
        },
      );
      const { budgetMb } = await client.system.hardware();
      await client.settings.set({ memory: { vramCapMb: 8192 } });
      if (context === undefined || budgetMb === null) {
        throw new Error('the studio built no engine, or its hardware check read no card');
      }

      const args = comfySupervisorOptions(context, await readEngineInstall(box.home), {
        known: undefined,
        started: null,
      });
      const flags = typeof args.extraArgs === 'function' ? args.extraArgs() : [];

      const [, reserve] = flags.slice(flags.indexOf('--reserve-vram'));
      expect(Number(reserve)).toBeCloseTo((budgetMb - 8192) / 1024, 2);
    } finally {
      await Promise.all(apps.splice(0).map((app) => app.stop()));
      await box.cleanup();
    }
  });
});

describe('settings.set memory ceilings', () => {
  const store = async () => {
    const settings = buildSettings(
      await loadConfig({ dataDir, port: 0 }),
      { publish: vi.fn() } as unknown as EventBus,
      { layout: runtimeLayout() },
    );
    const changed = vi.fn(() => Promise.resolve());
    // the running engine's ceiling flags, as the slot compares them with what a start would pass now
    const engine = { startedVram: null as number | null };
    settings.bindEngine({
      busy: () => undefined,
      changed: () => Promise.resolve(),
      flags: {
        known: () => undefined,
        started: () => ['--cpu'],
        memoryPending: () => engine.startedVram !== settings.config().memory?.vramCapMb,
        changed,
      },
    });
    return { settings, changed, engine };
  };

  it('stores a ceiling, tells the engine slot only when its flags move, and forgets it when set back to the whole amount', async () => {
    const { settings, changed, engine } = await store();
    expect(settings.get().memory).toMatchObject({ ramCapMb: null, vramCapMb: null });

    const set = await settings.set({ memory: { vramCapMb: 12_288 } });

    expect(set.memory).toMatchObject({ ramCapMb: null, vramCapMb: 12_288 });
    expect(set.engine?.pending).toBe(true);
    expect(configFile().memory).toEqual({ vramCapMb: 12_288 });
    expect(changed).toHaveBeenCalledTimes(1);

    engine.startedVram = 12_288; // the engine restarted with it
    await settings.set({ memory: { vramCapMb: 12_288 } });
    expect(changed).toHaveBeenCalledTimes(1); // the same ceiling again leaves the idle engine running

    await settings.set({ memory: { vramCapMb: null } });

    expect(configFile()).not.toHaveProperty('memory');
    expect(changed).toHaveBeenCalledTimes(2);

    await settings.set({ memory: { autoLoad: { llm: true } } });
    expect(changed).toHaveBeenCalledTimes(2); // a change that names no ceiling leaves the engine alone
  });

  it('refuses a ceiling below its floor or off the 128 MB step, writing nothing', async () => {
    const { settings } = await store();
    await expect(settings.set({ memory: { vramCapMb: 1024 } })).rejects.toBeDefined();
    await expect(settings.set({ memory: { ramCapMb: 8000 } })).rejects.toBeDefined();
    expect(configFile()).not.toHaveProperty('memory');
  });
});
