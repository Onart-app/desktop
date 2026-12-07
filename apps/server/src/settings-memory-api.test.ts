/**
 * The «Автоматично завантажувати» section of `config.json` on a studio started on port 0 with its own
 * data dir: the five memory keys are live, only departures reach the file, and a refused idle pair leaves the file and the
 * settings in force untouched. A `config.json` that predates the section (the queue's idle keys only) boots and reads them
 * as the idle defaults.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CLIENT_HEADER } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { memoryFile } from './settings-memory.ts';
import { noGpu } from './testing/no-gpu.ts';

import { refusalOf } from './testing/refusal.ts';
import { clientFor as studioClientFor } from './testing/studio-world.ts';

import type { StudioApp } from './create-app.ts';
import type { ApiContract } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';

type Client = ContractRouterClient<ApiContract>;

const clientFor = (url: string): Client => studioClientFor(url, { [CLIENT_HEADER]: 'test' });

const TMP = tmpdir();

/** The idle minutes an absent key reads as. */
const ABSENT = { idleToRamMinutes: 10, idleOutMinutes: 30 };

let dataDir: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  mkdirSync(TMP, { recursive: true });
  dataDir = mkdtempSync(join(TMP, 'server-memory-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

/** The `memory` section as the file holds it now. */
const memoryInFile = (): unknown =>
  (JSON.parse(configText() || '{}') as { memory?: unknown }).memory;

const configText = (): string => {
  try {
    return readFileSync(join(dataDir, 'config.json'), 'utf8');
  } catch {
    return '';
  }
};

/** A studio on port 0 over `dataDir`, its config read at start (`configJson` written first when given). */
const start = async (configJson?: object): Promise<Client> => {
  if (configJson !== undefined) {
    writeFileSync(join(dataDir, 'config.json'), JSON.stringify(configJson));
  }
  const app = createApp(await loadConfig({ dataDir, port: 0 }), {
    gpu: noGpu,
    missingFiles: () => Promise.resolve([]),
  });
  apps.push(app);
  return clientFor((await app.start()).url);
};

describe('settings.set memory: live keys, departures only, a refused idle pair', () => {
  it('applies the five memory keys live, writes only departures, and refuses an idle pair that inverts', async () => {
    const client = await start();
    expect((await client.settings.get()).memory).toEqual({
      autoLoad: { diffusion: false, llm: false, aux: false },
      groupWhere: { diffusion: 'auto', llm: 'auto', aux: 'auto' },
      places: {},
      idleToRamMinutes: 10,
      idleOutMinutes: 30,
      ramCapMb: null,
      vramCapMb: null,
    });

    await client.settings.set({
      memory: {
        autoLoad: { diffusion: true, llm: true, aux: true },
        idleToRamMinutes: 5,
        idleOutMinutes: null,
      },
    });
    expect(memoryInFile()).toEqual({
      autoLoad: { diffusion: true, llm: true, aux: true },
      idleToRamMinutes: 5,
      idleOutMinutes: null,
    });

    // back to the defaults: the switches off and the idle minutes equal to what an absent key reads as, so nothing is left
    await client.settings.set({
      memory: { autoLoad: { diffusion: false, llm: false, aux: false }, idleToRamMinutes: 10 },
    });
    expect(memoryInFile()).toEqual({ idleOutMinutes: null });

    const before = configText();
    const { code, data } = await refusalOf(client.settings.set({ memory: { idleOutMinutes: 3 } }));
    expect(code).toBe('INVALID_INPUT');
    expect(data).toMatchObject({ key: 'memory.idleOutMinutes' });
    expect(configText()).toBe(before);
    expect((await client.settings.get()).memory?.idleOutMinutes).toBeNull();
  });

  it('boots a config with only the queue idle keys and reads them as the idle defaults', async () => {
    const client = await start({ queue: { idleFreeMinutes: 15 } });
    expect((await client.settings.get()).memory).toEqual({
      autoLoad: { diffusion: false, llm: false, aux: false },
      groupWhere: { diffusion: 'auto', llm: 'auto', aux: 'auto' },
      places: {},
      idleToRamMinutes: 15,
      idleOutMinutes: 30,
      ramCapMb: null,
      vramCapMb: null,
    });
  });

  it('keeps fixed places as departures: merged per key, dropped when equal to the group, cleared by a group pick, kept over a restart', async () => {
    const encoder = 'textEncoder:0123456789abcdef';
    const vae = 'vae:fedcba9876543210';
    const diffusion = 'diffusion:aaaaaaaaaaaaaaaa';
    const client = await start();

    const set = await client.settings.set({
      memory: { places: { [encoder]: 'ram', [vae]: 'ram' } },
    });
    expect(set.memory?.places).toEqual({ [encoder]: 'ram', [vae]: 'ram' });

    // a key naming its group's place leaves the table; the other keys stay (merged per key)
    await client.settings.set({ memory: { places: { [vae]: 'auto' } } });
    expect(memoryInFile()).toEqual({ places: { [encoder]: 'ram' } });

    // a pick for a whole group clears that group's entries only
    await client.settings.set({ memory: { places: { [diffusion]: 'ram' } } });
    const group = await client.settings.set({ memory: { groupWhere: { aux: 'ram' } } });
    expect(group.memory?.groupWhere).toEqual({ diffusion: 'auto', llm: 'auto', aux: 'ram' });
    expect(group.memory?.places).toEqual({ [diffusion]: 'ram' });

    // an entry equal to the new group place is no departure; the group at its default leaves no key
    await client.settings.set({ memory: { places: { [encoder]: 'ram' } } });
    expect(memoryInFile()).toEqual({
      groupWhere: { aux: 'ram' },
      places: { [diffusion]: 'ram' },
    });

    await apps.pop()?.stop();
    const again = await start();
    const read = (await again.settings.get()).memory;
    expect(read?.groupWhere.aux).toBe('ram');
    expect(read?.places).toEqual({ [diffusion]: 'ram' });
  });

  it('clears a group change by the parts’ load type: a SeedVR2 part (a diffusion loader of an aux procedure) keeps its place when the image models’ place changes', () => {
    const seedvr2 = 'diffusion:5eed5eed5eed5eed';
    const model = 'diffusion:aaaaaaaaaaaaaaaa';
    const stored = { places: { [seedvr2]: 'ram', [model]: 'ram' } };
    const typeOf = (key: string) => (key === seedvr2 ? ('aux' as const) : undefined);
    expect(memoryFile(stored, { groupWhere: { diffusion: 'vram' } }, ABSENT, typeOf)).toEqual({
      groupWhere: { diffusion: 'vram' },
      places: { [seedvr2]: 'ram' },
    });
    // the helper models' own place clears it, and the image model's entry stays
    expect(memoryFile(stored, { groupWhere: { aux: 'vram' } }, ABSENT, typeOf)).toEqual({
      groupWhere: { aux: 'vram' },
      places: { [model]: 'ram' },
    });
  });

  it('reads past the older `groupPlace` of a config: the places come from `groupWhere`, and the next change drops the key', async () => {
    const client = await start({
      memory: {
        autoLoad: { diffusion: true },
        groupPlace: { diffusion: 'ram', llm: 'ram' },
        groupWhere: { llm: 'vram' },
        places: { 'vae:fedcba9876543210': 'ram' },
      },
    });
    const read = (await client.settings.get()).memory;
    expect(read?.groupWhere).toEqual({ diffusion: 'auto', llm: 'vram', aux: 'auto' });
    expect(read?.places).toEqual({ 'vae:fedcba9876543210': 'ram' });

    await client.settings.set({ memory: { autoLoad: { aux: true } } });
    expect(memoryInFile()).toEqual({
      autoLoad: { diffusion: true, aux: true },
      groupWhere: { llm: 'vram' },
      places: { 'vae:fedcba9876543210': 'ram' },
    });
  });
});
