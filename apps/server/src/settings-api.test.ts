import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  CLIENT_HEADER,
  DEFAULT_REMOTE_RIGHTS,
  HISTORY_DEPTH,
  UPDATE_DEFAULT_REPO,
  LlmTestResultSchema,
  SettingsGetResultSchema,
  SettingsSetResultSchema,
  StudioEventSchema,
} from '@onart/contracts';
import { safe } from '@orpc/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { noGpu } from './testing/no-gpu.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor as studioClientFor } from './testing/studio-world.ts';

import type { StudioApp } from './create-app.ts';
import type { ApiContract } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';
import type { Server } from 'node:http';

type Client = ContractRouterClient<ApiContract>;

const clientFor = (url: string): Client => studioClientFor(url, { [CLIENT_HEADER]: 'test' });

/** The `llm` section of the default settings: an external server, nothing picked, no key. */
const LLM_NO_KEY = {
  baseUrl: 'http://127.0.0.1:8080/v1',
  apiKeySet: false,
  temperature: 0.4,
  source: 'external',
  local: { models: {} },
  flags: '',
  flagsFacts: { pending: false, dropped: [] },
} as const;

/** The «Автоматично завантажувати» section of the default settings: every switch off, the queue's idle minutes. */
const DEFAULT_MEMORY = {
  autoLoad: { diffusion: false, llm: false, aux: false },
  groupWhere: { diffusion: 'auto', llm: 'auto', aux: 'auto' },
  places: {},
  idleToRamMinutes: 10,
  idleOutMinutes: 30,
  ramCapMb: null,
  vramCapMb: null,
};

const TMP = tmpdir();

let dataDir: string;
const apps: StudioApp[] = [];
const servers: Server[] = [];

beforeEach(() => {
  mkdirSync(TMP, { recursive: true });
  dataDir = mkdtempSync(join(TMP, 'server-settings-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  for (const server of servers.splice(0)) {
    server.close();
  }
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

/** A fake OpenAI server on port 0 listing `ids`; returns its `/v1` base URL. */
const fakeOpenAi = async (ids: string[]): Promise<string> => {
  const server = createServer((request, response) => {
    const ok = request.url === '/v1/models';
    response
      .writeHead(ok ? 200 : 404, { 'content-type': 'application/json' })
      .end(JSON.stringify({ data: ids.map((id) => ({ id })) }));
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  return `http://127.0.0.1:${String(typeof address === 'object' && address ? address.port : 0)}/v1`;
};

const start = async (configJson?: object) => {
  if (configJson) {
    writeFileSync(join(dataDir, 'config.json'), JSON.stringify(configJson));
  }
  const app = createApp(await loadConfig({ dataDir, port: 0 }), { gpu: noGpu });
  apps.push(app);
  const studio = await app.start();
  return { studio, client: clientFor(studio.url) };
};

const configFile = (): Record<string, unknown> =>
  JSON.parse(readFileSync(join(dataDir, 'config.json'), 'utf8')) as Record<string, unknown>;

describe('settings.*', () => {
  it('answers the defaults and never carries a key', async () => {
    const { client } = await start({ llm: { apiKey: 'sk-secret' } });
    const { pathsInForce, networkInForce, ...settings } = SettingsGetResultSchema.parse(
      await client.settings.get(),
    );
    expect(pathsInForce.gallery).toBe(join(dataDir, 'projects'));
    // a test studio is pinned to loopback (--port): the access is off, whatever addresses this PC has
    expect(networkInForce).toMatchObject({ lan: false });
    expect(settings).toEqual({
      llm: { ...LLM_NO_KEY, apiKeySet: true },
      network: { allowedHosts: [], lan: false, port: 9240 },
      paths: {},
      devices: { textEncoder: {} },
      models: { variants: {}, params: {}, families: {} },
      agent: {
        mcp: { enabled: false, port: 9243 },
        maintenance: { enabled: false, message: '' },
      },
      access: { passwordSet: false, passwordOn: false },
      memory: DEFAULT_MEMORY,
      history: { depth: HISTORY_DEPTH.default },
      keys: { singleLetter: true },
      previews: { sharp: false },
      engine: { flags: [], pending: false, dropped: [], local: true },
      prompts: {},
      helpers: { degrid: 'auto' },
      remote: { rights: DEFAULT_REMOTE_RIGHTS },
      storage: { trashAfterDays: null },
      sourceKeys: { huggingfaceSet: false, civitaiSet: false },
      update: { repo: UPDATE_DEFAULT_REPO },
      cloud: {
        providers: [
          { id: 'fal', keySet: false },
          { id: 'openrouter', keySet: false },
          { id: 'openai', keySet: false },
          { id: 'together', keySet: false },
          { id: 'recraft', keySet: false },
          { id: 'bfl', keySet: false },
          { id: 'gemini', keySet: false },
          { id: 'ideogram', keySet: false },
          { id: 'runware', keySet: false },
          { id: 'replicate', keySet: false },
          { id: 'higgsfield', keySet: false },
        ],
        connections: [],
        agentsMaySpend: false,
        spent: 0,
      },
    });
    expect(JSON.stringify(settings)).not.toContain('sk-secret');
  });

  it('writes config.json atomically, keeps the other keys and answers without the key', async () => {
    const { client } = await start({ allowedHosts: ['pc.ts.net'], llm: { timeoutMs: 5000 } });
    const set = SettingsSetResultSchema.parse(
      await client.settings.set({
        llm: {
          baseUrl: 'http://localhost:11434/v1/',
          model: 'qwen3-4b',
          apiKey: 'sk-1',
          temperature: 0.2,
        },
      }),
    );
    expect(set).toEqual({
      llm: {
        ...LLM_NO_KEY,
        baseUrl: 'http://localhost:11434/v1',
        model: 'qwen3-4b',
        apiKeySet: true,
        temperature: 0.2,
      },
      network: { allowedHosts: ['pc.ts.net'], lan: false, port: 9240 },
      paths: {},
      devices: { textEncoder: {} },
      models: { variants: {}, params: {}, families: {} },
      agent: {
        mcp: { enabled: false, port: 9243 },
        maintenance: { enabled: false, message: '' },
      },
      access: { passwordSet: false, passwordOn: false },
      memory: DEFAULT_MEMORY,
      history: { depth: HISTORY_DEPTH.default },
      keys: { singleLetter: true },
      previews: { sharp: false },
      engine: { flags: [], pending: false, dropped: [], local: true },
      prompts: {},
      helpers: { degrid: 'auto' },
      remote: { rights: DEFAULT_REMOTE_RIGHTS },
      storage: { trashAfterDays: null },
      sourceKeys: { huggingfaceSet: false, civitaiSet: false },
      update: { repo: UPDATE_DEFAULT_REPO },
      cloud: {
        providers: [
          { id: 'fal', keySet: false },
          { id: 'openrouter', keySet: false },
          { id: 'openai', keySet: false },
          { id: 'together', keySet: false },
          { id: 'recraft', keySet: false },
          { id: 'bfl', keySet: false },
          { id: 'gemini', keySet: false },
          { id: 'ideogram', keySet: false },
          { id: 'runware', keySet: false },
          { id: 'replicate', keySet: false },
          { id: 'higgsfield', keySet: false },
        ],
        connections: [],
        agentsMaySpend: false,
        spent: 0,
      },
    });
    expect(configFile()).toEqual({
      allowedHosts: ['pc.ts.net'],
      llm: {
        timeoutMs: 5000,
        baseUrl: 'http://localhost:11434/v1',
        model: 'qwen3-4b',
        apiKey: 'sk-1',
        temperature: 0.2,
      },
    });
    expect(readdirSync(dataDir).filter((name) => name.endsWith('.tmp'))).toEqual([]);
    expect(await client.settings.get()).toMatchObject({
      llm: set.llm,
      network: set.network,
      paths: set.paths,
    });
  });

  it('creates config.json when there is none, and a partial change keeps the rest', async () => {
    const { client } = await start();
    expect(existsSync(join(dataDir, 'config.json'))).toBe(false);
    await client.settings.set({ llm: { model: 'a' } });
    await client.settings.set({ llm: { temperature: 1 } });
    expect(configFile()).toEqual({ llm: { model: 'a', temperature: 1 } });
  });

  it('starts on a file with keys a newer build wrote, logs their paths once at warn, and keeps them across a change', async () => {
    const newer = { recipe: { on: true }, network: { lan: false, relay: 1 } };
    const { studio, client } = await start(newer);
    await client.settings.set({ history: { depth: 100 } });
    await client.settings.set({ llm: { model: 'a' } });

    expect(configFile()).toEqual({ ...newer, history: { depth: 100 }, llm: { model: 'a' } });
    await Promise.all(apps.splice(0).map((app) => app.stop()));
    const lines = readFileSync(studio.logFile, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((line) => line.module === 'settings' && Array.isArray(line.keys));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 'warn',
      keys: expect.arrayContaining(['recipe', 'network.relay']) as unknown,
    });
  });

  it('forgets the model and the key when they are set empty', async () => {
    const { client } = await start({ llm: { model: 'a', apiKey: 'k' } });
    const set = await client.settings.set({ llm: { model: '', apiKey: '' } });
    // nothing names a server any more: the studio's own helper, none chosen
    expect(set.llm).toEqual({ ...LLM_NO_KEY, source: 'studio' });
    expect(configFile()).toEqual({ llm: {} });
  });

  it('puts back the key the last change took away, and refuses when there is none', async () => {
    const { client } = await start({ llm: { apiKey: 'k1' } });
    expect((await safe(client.settings.set({ llm: { restoreApiKey: true } }))).error).toMatchObject(
      { code: 'INVALID_INPUT' },
    );
    await client.settings.set({ llm: { apiKey: 'k2' } });
    const back = await client.settings.set({ llm: { restoreApiKey: true } });
    expect(back.llm.apiKeySet).toBe(true);
    expect(configFile()).toEqual({ llm: { apiKey: 'k1' } });
    await client.settings.set({ llm: { apiKey: '' } });
    expect((await client.settings.set({ llm: { restoreApiKey: true } })).llm.apiKeySet).toBe(true);
    expect(configFile()).toEqual({ llm: { apiKey: 'k1' } });
  });

  it('refuses a bad value with INVALID_INPUT and leaves the file and the live settings alone', async () => {
    const { client } = await start({ llm: { model: 'a' } });
    const before = readFileSync(join(dataDir, 'config.json'), 'utf8');
    for (const llm of [{ baseUrl: 'localhost:8080' }, { temperature: 3 }]) {
      const { error } = await safe(client.settings.set({ llm }));
      expect(error).toMatchObject({ code: 'INVALID_INPUT' });
    }
    expect(readFileSync(join(dataDir, 'config.json'), 'utf8')).toBe(before);
    expect((await client.settings.get()).llm.model).toBe('a');
  });

  it('takes llm.source and llm.local: a source is written, and an uninstalled model is refused', async () => {
    const { client } = await start({ llm: { model: 'a' } });
    const set = await client.settings.set({ llm: { source: 'studio' } });
    expect(set.llm.source).toBe('studio');
    expect(configFile()).toEqual({ llm: { model: 'a', source: 'studio' } });

    const before = readFileSync(join(dataDir, 'config.json'), 'utf8');
    const { error } = await safe(client.settings.set({ llm: { local: { active: 'x' } } }));
    expect(error).toMatchObject({
      code: 'INVALID_INPUT',
      data: { key: 'llm.local.active', reason: 'not-installed' },
    });
    expect(readFileSync(join(dataDir, 'config.json'), 'utf8')).toBe(before);
  });

  it('takes history.depth live from 15 to 200, writes only a departure from 50 and refuses outside the range', async () => {
    const { client } = await start({ history: { depth: 30 } });
    expect((await client.settings.get()).history).toEqual({ depth: 30 });

    const set = await client.settings.set({ history: { depth: 45 } });
    expect(set.history).toEqual({ depth: 45 });
    expect(configFile().history).toEqual({ depth: 45 });

    const before = readFileSync(join(dataDir, 'config.json'), 'utf8');
    for (const depth of [HISTORY_DEPTH.min - 1, HISTORY_DEPTH.max + 1]) {
      expect((await refusalOf(client.settings.set({ history: { depth } }))).code).toBe(
        'INVALID_INPUT',
      );
    }
    expect(readFileSync(join(dataDir, 'config.json'), 'utf8')).toBe(before);

    await client.settings.set({ history: { depth: HISTORY_DEPTH.default } });
    expect(configFile()).not.toHaveProperty('history');
    expect((await client.settings.get()).history).toEqual({ depth: HISTORY_DEPTH.default });
  });

  it('takes keys.singleLetter live, stores only the switch turned off and takes it back to nothing', async () => {
    const { client } = await start();
    expect((await client.settings.get()).keys).toEqual({ singleLetter: true });

    const off = await client.settings.set({ keys: { singleLetter: false } });
    expect(off.keys).toEqual({ singleLetter: false });
    expect(configFile().keys).toEqual({ singleLetter: false });

    const on = await client.settings.set({ keys: { singleLetter: true } });
    expect(on.keys).toEqual({ singleLetter: true });
    expect(configFile()).not.toHaveProperty('keys');
  });

  it('takes previews.sharp live, stores only the switch turned on and takes it back to nothing', async () => {
    const { client } = await start();
    expect((await client.settings.get()).previews).toEqual({ sharp: false });

    const on = await client.settings.set({ previews: { sharp: true } });
    expect(on.previews).toEqual({ sharp: true });
    expect(configFile().previews).toEqual({ sharp: true });

    const off = await client.settings.set({ previews: { sharp: false } });
    expect(off.previews).toEqual({ sharp: false });
    expect(configFile()).not.toHaveProperty('previews');
  });

  it('emits settings.changed with the new settings (no key)', async () => {
    const { studio, client } = await start();
    await client.settings.set({ llm: { model: 'm', apiKey: 'sk-x' } });
    const events = studio.events
      .readAfter(0)
      .map((event) => StudioEventSchema.parse(event))
      .filter((event) => event.type === 'settings.changed');
    expect(events).toHaveLength(1);
    expect(events[0]?.data).toEqual({
      llm: { ...LLM_NO_KEY, model: 'm', apiKeySet: true },
      network: { allowedHosts: [], lan: false, port: 9240 },
      paths: {},
      devices: { textEncoder: {} },
      models: { variants: {}, params: {}, families: {} },
      agent: {
        mcp: { enabled: false, port: 9243 },
        maintenance: { enabled: false, message: '' },
      },
      access: { passwordSet: false, passwordOn: false },
      memory: DEFAULT_MEMORY,
      history: { depth: HISTORY_DEPTH.default },
      keys: { singleLetter: true },
      previews: { sharp: false },
      engine: { flags: [], pending: false, dropped: [], local: true },
      prompts: {},
      helpers: { degrid: 'auto' },
      remote: { rights: DEFAULT_REMOTE_RIGHTS },
      storage: { trashAfterDays: null },
      sourceKeys: { huggingfaceSet: false, civitaiSet: false },
      update: { repo: UPDATE_DEFAULT_REPO },
      cloud: {
        providers: [
          { id: 'fal', keySet: false },
          { id: 'openrouter', keySet: false },
          { id: 'openai', keySet: false },
          { id: 'together', keySet: false },
          { id: 'recraft', keySet: false },
          { id: 'bfl', keySet: false },
          { id: 'gemini', keySet: false },
          { id: 'ideogram', keySet: false },
          { id: 'runware', keySet: false },
          { id: 'replicate', keySet: false },
          { id: 'higgsfield', keySet: false },
        ],
        connections: [],
        agentsMaySpend: false,
        spent: 0,
      },
    });
    expect(JSON.stringify(events)).not.toContain('sk-x');
  });

  it('testLlm reads /models of the server now configured, with no restart', async () => {
    const { client } = await start();
    await client.settings.set({ llm: { baseUrl: 'http://127.0.0.1:1/v1' } });
    const dead = LlmTestResultSchema.parse(await client.settings.testLlm());
    expect(dead.ok).toBe(false);
    expect(dead.error).toMatch(/cannot be reached|answered/);

    const baseUrl = await fakeOpenAi(['qwen3-4b', 'gemma-3']);
    await client.settings.set({ llm: { baseUrl } });
    expect(LlmTestResultSchema.parse(await client.settings.testLlm())).toEqual({
      ok: true,
      models: ['qwen3-4b', 'gemma-3'],
      knobs: [],
      priced: false,
    });
  });

  it('keeps the values and the limit set for an external server, and forgets them when left out or null', async () => {
    const { client } = await start();
    const llm = { sampling: { topP: 0.8, topK: 20 }, monthlyLimit: 5 };
    expect((await client.settings.set({ llm })).llm).toMatchObject({ ...llm, spent: 0 });
    const less = await client.settings.set({ llm: { sampling: { topK: 20 }, monthlyLimit: null } });
    expect(less.llm).toMatchObject({ sampling: { topK: 20 } });
    expect(less.llm).not.toHaveProperty('monthlyLimit');
    const none = await client.settings.set({ llm: { sampling: {} } });
    expect(none.llm).not.toHaveProperty('sampling');
  });
});
