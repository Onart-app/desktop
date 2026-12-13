import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CONFIG_VERSION } from './config-version.ts';
import { loadConfig, readConfigFile, writeConfigFile } from './config.ts';

let dataDir: string;
let file: string;
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-config-version-'));
  file = join(dataDir, 'config.json');
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

/** What a file holds on disk, as the JSON the studio wrote. */
const onDisk = (): Record<string, unknown> =>
  JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;

/** A file of version 0 (before the key): every kind of value a person sets, the one assistant server in its old keys. */
const VERSION_0 = {
  ports: { engine: 9300 },
  allowedHosts: ['pc.tail1234.ts.net'],
  memory: { autoLoad: { diffusion: true } },
  llm: {
    baseUrl: 'http://localhost:11434/v1',
    apiKey: 'sk-his-key',
    model: 'qwen3',
    sampling: { topP: 0.9 },
  },
} as const;

describe('config.json version', () => {
  it('reads a file of version 0 with every value he set kept, the one assistant server as the list’s first', async () => {
    writeFileSync(file, JSON.stringify(VERSION_0));

    expect(await readConfigFile(file)).toEqual({ version: CONFIG_VERSION, ...VERSION_0 });

    const config = await loadConfig({ dataDir });
    expect(config.ports.engine).toBe(9300);
    expect(config.allowedHosts).toContain('pc.tail1234.ts.net');
    expect(config.memory?.autoLoad?.diffusion).toBe(true);
    expect(config.llm).toMatchObject({
      source: 'external',
      model: 'qwen3',
      active: 'llm-1',
      serversMade: 1,
    });
    expect(config.llm.servers).toEqual([
      {
        id: 'llm-1',
        address: 'http://localhost:11434/v1',
        key: 'sk-his-key',
        model: 'qwen3',
        sampling: { topP: 0.9 },
      },
    ]);
  });

  it('reads a file of version 0 that names no old key as it is, and a file of the current version untouched', async () => {
    writeFileSync(
      file,
      JSON.stringify({ llm: { temperature: 0.5 }, keys: { singleLetter: false } }),
    );
    expect(await readConfigFile(file)).toEqual({
      version: CONFIG_VERSION,
      llm: { temperature: 0.5 },
      keys: { singleLetter: false },
    });

    const current = { version: CONFIG_VERSION, llm: { baseUrl: 'http://localhost:11434/v1' } };
    writeFileSync(file, JSON.stringify(current));
    expect(await readConfigFile(file)).toEqual(current);
  });

  it('stamps the version on every write and loses no value of a file of version 0', async () => {
    await writeConfigFile(file, VERSION_0);

    expect(Object.keys(onDisk())[0]).toBe('version');
    expect(onDisk()).toEqual({ version: CONFIG_VERSION, ...VERSION_0 });
  });

  it('reads a file of a newer version past the keys it does not know and writes it back with its version and those keys', async () => {
    const newer = { version: CONFIG_VERSION + 4, ports: { engine: 9300 }, recipe: { on: true } };
    writeFileSync(file, JSON.stringify(newer));

    const config = await loadConfig({ dataDir });
    expect(config.ports.engine).toBe(9300);
    expect(config.ignoredKeys).toEqual(['recipe']);

    await writeConfigFile(file, await readConfigFile(file));
    expect(onDisk()).toEqual(newer);
  });

  it('refuses a version that is not a whole number', async () => {
    writeFileSync(file, JSON.stringify({ version: 'one' }));
    await expect(loadConfig({ dataDir })).rejects.toThrow(/version/);
  });
});
