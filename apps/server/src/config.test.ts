import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { parseServerArgs } from './args.ts';
import { loadConfig } from './config.ts';
import { loraDropFolder, loraFolders } from './model-roots.ts';

let dataDir: string;
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-config-'));
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

const writeConfig = (text: string): void => {
  writeFileSync(join(dataDir, 'config.json'), text);
};

const LLM_DEFAULTS = {
  baseUrl: 'http://127.0.0.1:8080/v1',
  temperature: 0.4,
  timeoutMs: 60_000,
  // no `llm` section (or none naming a server): the studio's own helper with no model active, which spawns nothing
  source: 'studio',
  local: { models: {}, quants: {} },
  servers: [],
  serversMade: 0,
};

describe('loadConfig', () => {
  it('reads a partial file (with a Notepad BOM) and lets --port win and pins loopback', async () => {
    writeConfig('\uFEFF{ "ports": { "engine": 9300 }, "allowedHosts": ["pc.tail1234.ts.net"] }');

    expect(await loadConfig({ dataDir, port: 0 })).toMatchObject({
      dataDir,
      ports: { engine: 9300 },
      listenPort: 0,
      lanInForce: false,
      portPinned: true,
      allowedHosts: ['pc.tail1234.ts.net'],
    });
  });

  it('reads the password of other devices: a hash with no switch is on (a file from before the switch), the switch apart from it', async () => {
    const passwordHash = 'scrypt$16384$8$1$AAAA$BBBB';
    const read = async (access: object) => {
      writeConfig(JSON.stringify({ access }));
      return (await loadConfig({ dataDir })).access;
    };
    expect(await read({ passwordHash })).toEqual({ passwordHash, passwordOn: true });
    expect(await read({ passwordHash, passwordOn: false })).toEqual({
      passwordHash,
      passwordOn: false,
    });
    expect(await read({ passwordHash, passwordOn: true })).toEqual({
      passwordHash,
      passwordOn: true,
    });
    // a switch with no password to ask for reads as off
    expect(await read({ passwordOn: true })).toEqual({ passwordOn: false });
    // a password typed into the file refuses it: the password section reads no key it does not know, so it never reads as off
    writeConfig('{ "access": { "password": "hunter22" }, "recipe": 1 }');
    await expect(loadConfig({ dataDir })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('reads the llm section: a base URL is normalised, a bad one names the key', async () => {
    writeConfig('{ "llm": { "baseUrl": "http://localhost:11434/v1/", "model": "qwen3" } }');
    expect((await loadConfig({ dataDir })).llm).toEqual({
      ...LLM_DEFAULTS,
      source: 'external',
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen3',
      servers: [{ id: 'llm-1', address: 'http://localhost:11434/v1', model: 'qwen3' }],
      active: 'llm-1',
      serversMade: 1,
    });

    writeConfig('{ "llm": { "baseUrl": "nope" } }');
    await expect(loadConfig({ dataDir })).rejects.toThrow(/baseUrl/);
  });

  it('takes any other address as an external server, and a config naming none as the studio’s own', async () => {
    writeConfig('{ "llm": { "baseUrl": "http://127.0.0.1:9246/v1" } }');
    expect((await loadConfig({ dataDir })).llm).toMatchObject({
      source: 'external',
      baseUrl: 'http://127.0.0.1:9246/v1',
      local: { models: {} },
    });
    writeConfig('{ "llm": { "model": "qwen3" } }');
    expect((await loadConfig({ dataDir })).llm).toMatchObject({ source: 'external' });
    writeConfig('{ "llm": { "temperature": 0.5 } }');
    expect((await loadConfig({ dataDir })).llm).toMatchObject({
      source: 'studio',
      local: { models: {} },
    });
    writeConfig('{ "llm": {} }');
    expect((await loadConfig({ dataDir })).llm).toEqual(LLM_DEFAULTS);
  });

  it('reads a written source as it is, with the active model and the model’s own values', async () => {
    writeConfig(
      JSON.stringify({
        llm: {
          baseUrl: 'http://127.0.0.1:9246/v1',
          source: 'external',
          local: { active: 'X.gguf', models: { 'X.gguf': { temperature: 0.2, context: 16_384 } } },
        },
      }),
    );
    expect((await loadConfig({ dataDir })).llm).toEqual({
      ...LLM_DEFAULTS,
      baseUrl: 'http://127.0.0.1:9246/v1',
      source: 'external',
      local: {
        active: 'X.gguf',
        models: { 'X.gguf': { temperature: 0.2, context: 16_384 } },
        quants: {},
      },
      servers: [{ id: 'llm-1', address: 'http://127.0.0.1:9246/v1' }],
      active: 'llm-1',
      serversMade: 1,
    });
    writeConfig('{ "llm": { "source": "studio" } }');
    expect((await loadConfig({ dataDir })).llm).toMatchObject({
      source: 'studio',
      local: { models: {} },
    });
  });

  it('reads a config that stored a device per helper model: that device is dropped (the memory placement decides), the encoder’s cpu is kept', async () => {
    writeConfig(
      JSON.stringify({
        llm: {
          source: 'studio',
          local: { active: 'X.gguf', models: { 'X.gguf': { device: 'cpu', context: 16_384 } } },
        },
        devices: { textEncoder: { 'qwen-image-2.1': 'cpu' } },
      }),
    );
    const config = await loadConfig({ dataDir });
    expect(config.llm.local.models).toEqual({ 'X.gguf': { context: 16_384 } });
    expect(config.devices).toEqual({ textEncoder: { 'qwen-image-2.1': 'cpu' } });
  });

  it('still loads a file that names the retired modelDirs, and reads no folder from it', async () => {
    writeConfig('{ "modelDirs": ["D:\\\\models"] }');
    const config = await loadConfig({ dataDir });

    expect(loraFolders(config)).toEqual([join(dataDir, 'models', 'loras')]);
  });

  it('takes the LoRA drop folder as a Windows absolute path, and the folder lists follow it', async () => {
    writeConfig('{ "loras": { "dropFolder": "E:\\\\drop" } }');
    const config = await loadConfig({ dataDir });
    expect(config.loras).toEqual({ dropFolder: 'E:\\drop' });
    expect(loraDropFolder(config)).toBe('E:\\drop');
    expect(loraFolders(config)).toEqual([join(dataDir, 'models', 'loras'), 'E:\\drop']);

    writeConfig('{ "loras": { "dropFolder": "drop" } }');
    await expect(loadConfig({ dataDir })).rejects.toThrow(/loras\.dropFolder/);
  });

  it('defaults the drop folder to the loras folder of the studio’s own models folder', async () => {
    const own = join(dataDir, 'models', 'loras');
    const config = await loadConfig({ dataDir });

    expect(loraFolders(config)).toEqual([own]);
    expect(loraDropFolder(config)).toBe(own);
  });

  it('reads the chosen model variants and names the key of a bad one', async () => {
    writeConfig(
      '{ "models": { "variants": { "qwen-image-2.1": { "diffusion": "int4_convrot" } } } }',
    );
    expect((await loadConfig({ dataDir })).models).toEqual({
      variants: { 'qwen-image-2.1': { diffusion: 'int4_convrot' } },
      params: {},
      families: {},
    });

    writeConfig('{ "models": { "variants": { "qwen-image-2.1": { "diffusion": "INT4" } } } }');
    await expect(loadConfig({ dataDir })).rejects.toThrow(/models\.variants/);

    writeConfig('{ "models": { "variants": {}, "other": 1 } }');
    expect((await loadConfig({ dataDir })).ignoredKeys).toEqual(['models.other']);
  });

  it('reads the queue policy, and refuses to stop the engine before it frees its models', async () => {
    writeConfig('{ "queue": { "minFreeVramMb": 6000, "idleFreeMinutes": 5 } }');
    expect((await loadConfig({ dataDir })).queue).toEqual({
      minFreeVramMb: 6000,
      idleFreeMinutes: 5,
      idleStopMinutes: 30,
    });

    writeConfig('{ "queue": { "idleFreeMinutes": 20, "idleStopMinutes": 10 } }');
    await expect(loadConfig({ dataDir })).rejects.toThrow(/idleStopMinutes must not be smaller/);

    writeConfig('{ "queue": { "idleFreeMinutes": 0 } }');
    await expect(loadConfig({ dataDir })).rejects.toThrow(/queue\.idleFreeMinutes/);
  });

  it('names the file and every bad key in plain words', async () => {
    writeConfig('{ "ports": { "server": "9240" }, "allowedHost": [] }');

    const failure = loadConfig({ dataDir });
    await expect(failure).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(failure).rejects.toThrow(/config\.json is invalid/);
    await expect(failure).rejects.toThrow(/ports\.server/);
    await expect(failure).rejects.toThrow(/allowedHost/);
  });

  it('reads a file a newer build wrote: keys this one does not know are ignored and named by path', async () => {
    writeConfig('{ "ports": { "engine": 9300, "relay": 9500 }, "recipe": { "on": true } }');

    const config = await loadConfig({ dataDir });
    expect(config.ports.engine).toBe(9300);
    expect([...(config.ignoredKeys ?? [])].sort()).toEqual(['ports.relay', 'recipe']);
  });

  it('still refuses a wrong value beside an unknown key', async () => {
    writeConfig('{ "ports": { "engine": "9300" }, "recipe": 1 }');
    await expect(loadConfig({ dataDir })).rejects.toThrow(/ports\.engine/);
  });

  it('listens on the home network only when the file turns it on, on the port of the file', async () => {
    writeConfig('{ "network": { "lan": true }, "ports": { "server": 9300 } }');

    expect(await loadConfig({ dataDir })).toMatchObject({
      network: { lan: true },
      listenPort: 9300,
      lanInForce: true,
    });
  });

  it('pins loopback for an explicit --port, so a test or an agent studio never opens the firewall', async () => {
    writeConfig('{ "network": { "lan": true }, "ports": { "server": 9300 } }');

    expect(await loadConfig({ dataDir, port: 9351 })).toMatchObject({
      // the file still says what is configured; the process binds what it was told
      ports: { server: 9300 },
      network: { lan: true },
      listenPort: 9351,
      lanInForce: false,
    });
    expect(await loadConfig({ dataDir, port: 0 })).toMatchObject({
      listenPort: 0,
      lanInForce: false,
    });
  });

  it('refuses the Figma plugin ports', async () => {
    writeConfig('{ "ports": { "server": 9223 } }');

    await expect(loadConfig({ dataDir })).rejects.toThrow(/9223–9232 belong to the Figma/);
  });

  it('refuses one port for the studio and the engine', async () => {
    writeConfig('{ "ports": { "server": 9300, "engine": 9300 } }');

    await expect(loadConfig({ dataDir })).rejects.toThrow(/cannot share a port/);
  });

  it('says where the JSON breaks', async () => {
    writeConfig('{ "ports": ');

    await expect(loadConfig({ dataDir })).rejects.toThrow(/config\.json is not valid JSON/);
  });
});

describe('parseServerArgs', () => {
  it('reads --data-dir and --port', () => {
    expect(parseServerArgs(['--data-dir', 'E:\\x', '--port', '0'])).toEqual({
      dataDir: 'E:\\x',
      port: 0,
    });
    expect(parseServerArgs([])).toEqual({});
  });

  it('refuses unknown flags, a bad port and the reserved range', () => {
    expect(() => parseServerArgs(['--prot', '1'])).toThrow(/usage:/);
    expect(() => parseServerArgs(['--port', 'abc'])).toThrow(/--port abc/);
    expect(() => parseServerArgs(['--port', '9230'])).toThrow(/Figma/);
    // the studio's own llama-server takes 9250-9254: a studio, an agent's or a world's never binds them
    for (const port of ['9250', '9252', '9254']) {
      expect(() => parseServerArgs(['--port', port])).toThrow(/llama-server/);
    }
    expect(parseServerArgs(['--port', '9255'])).toEqual({ port: 9255 });
  });
});
