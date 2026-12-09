import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { LlmServerStatusSchema } from '@onart/contracts';
import { makeFakeGguf } from '@onart/infra/testing';
import { safe } from '@orpc/client';
import { describe, expect, it } from 'vitest';

import { productionLlm } from './llm-runtime.ts';
import {
  correct,
  QWEN_ID,
  serverStatus as status,
  startLlm,
  useLlmWorld,
} from './testing/llm-world.ts';
import { loadLlm } from './testing/llm-load.ts';

import { refusalOf } from './testing/refusal.ts';
import { waitFor } from '@onart/contracts/testing';

import type { LlmHarness } from './testing/llm-world.ts';
import type { ProcessFacts } from '@onart/core';

useLlmWorld();

const GEMMA_ID = 'Gemma-4-E4B-Q4_K_M.gguf';

/** A second installed model, hand-placed beside the Qwen pair: Gemma. */
const placeGemma = (root: string): void => {
  mkdirSync(join(root, 'llm'), { recursive: true });
  writeFileSync(
    join(root, 'llm', GEMMA_ID),
    makeFakeGguf({
      architecture: 'gemma4',
      name: 'Gemma 4 E4B',
      blockCount: 34,
      contextLength: 131_072,
      headCount: 8,
      headCountKv: 2,
      keyLength: 256,
      valueLength: 256,
      padTo: 50_000,
    }),
  );
};

/** The argument after `flag` in the arguments a fake process was started with. */
const argAfter = (args: readonly string[], flag: string): string | undefined =>
  args[args.indexOf(flag) + 1];

/** The `llm.server` states the events went through, in order. */
const stateNames = (h: LlmHarness): string[] =>
  h
    .events('llm.server')
    .map((event) => LlmServerStatusSchema.parse(event.data).state)
    .filter((state, index, all) => state !== all[index - 1]);

describe('starting the studio’s own llama-server', () => {
  it('spawns nothing at boot or for a call, and the load starts it inside its lease with the profile’s sampling', async () => {
    const h = await startLlm();
    expect(h.host.processes).toHaveLength(0);
    expect(await status(h)).toMatchObject({ source: 'studio', state: 'stopped' });
    expect(await refusalOf(correct(h))).toMatchObject({ data: { reason: 'not-loaded' } });
    // the refusal is the studio's state, answered 409 like MODEL_NOT_LOADED, not a 503 of a service that is down
    expect((await safe(correct(h))).error).toMatchObject({ code: 'LLM_UNAVAILABLE', status: 409 });
    expect(h.host.processes).toHaveLength(0);

    expect(await loadLlm(h)).toMatchObject({ refused: [] });
    expect(await correct(h)).toBe('A red fox in fresh snow at dawn.');

    expect(h.host.processes).toHaveLength(1);
    const [process] = h.host.processes;
    const args = process?.launch.args ?? [];
    expect(argAfter(args, '-m')).toBe(join(h.root, 'llm', QWEN_ID));
    expect(argAfter(args, '--mmproj')).toBe(join(h.root, 'llm', 'mmproj-F16.gguf'));
    expect(argAfter(args, '--alias')).toBe('onart-llm');
    expect(argAfter(args, '--port')).toBe(String(h.port));
    expect(argAfter(args, '--host')).toBe('127.0.0.1');
    expect(argAfter(args, '-c')).toBe('8192');
    expect(process?.launch.logFile).toBe(join(h.dataDir, 'logs', 'llm.log'));
    // the request names the alias and carries Qwen3.5's recommended values
    expect(h.host.chats).toHaveLength(1);
    expect(h.host.chats[0]?.body).toMatchObject({
      model: 'onart-llm',
      temperature: 0.7,
      top_p: 0.8,
      top_k: 20,
      presence_penalty: 1,
    });
    expect(await status(h)).toMatchObject({ state: 'ready', port: h.port, device: 'gpu' });
    expect(stateNames(h)).toEqual(expect.arrayContaining(['starting', 'ready']));
    // llm.json records the process, so only this data dir may end it
    const record = JSON.parse(readFileSync(join(h.dataDir, 'run', 'llm.json'), 'utf8')) as {
      pid: number;
      port: number;
      model: string;
    };
    expect(record).toMatchObject({ pid: process?.pid, port: h.port, model: QWEN_ID });
  });

  it('keeps the studio free of a launcher unless one is wired, and gives a --port studio none', async () => {
    const bare = await startLlm({ noLaunch: true });
    await bare.client.memory.load({ targets: [{ llm: true }], to: 'vram' });
    await waitFor(async () => (await status(bare)).state === 'failed', 'the start to fail');
    expect(await status(bare)).toMatchObject({ state: 'failed', reason: 'other' });
    expect(await refusalOf(correct(bare))).toMatchObject({
      code: 'LLM_UNAVAILABLE',
      data: { reason: 'failed' },
    });
    expect(bare.host.processes).toHaveLength(0);

    expect(productionLlm({ portPinned: true, llm: {} })).toBeUndefined();
    expect(productionLlm({ portPinned: false, llm: {} })?.launcher).toBeDefined();
    // a pinned studio whose config opts in gets the launcher on its one port, never the studio's range
    const opted = productionLlm({ portPinned: true, llm: { launch: { port: 9398 } } });
    expect(opted?.launcher).toBeDefined();
    expect(opted?.ports).toEqual([9398]);
    expect(productionLlm({ portPinned: false, llm: {} })?.ports).toBeUndefined();
  });
});

describe('the chosen model lands after the studio looked', () => {
  it('tells every window the assistant can start once the chosen file is read, with nothing started', async () => {
    const h = await startLlm({ config: { source: 'studio', local: { active: GEMMA_ID } } });
    expect(await status(h)).toMatchObject({ state: 'no-model' });

    placeGemma(h.root);
    await h.client.llm.installed(); // the scan that finds the file; its hash settling is the catalog's change

    await waitFor(
      () => stateNames(h).at(-1) === 'stopped',
      'the studio to say the assistant can start',
    );
    expect(h.host.processes).toHaveLength(0);
  });
});

describe('changing the model', () => {
  it('marks the server stale for a new model and starts nothing, and «Перезавантажити» restarts it on the new files', async () => {
    const h = await startLlm();
    placeGemma(h.root);
    await loadLlm(h);
    const first = h.host.processes[0];

    await h.client.settings.set({ llm: { local: { active: GEMMA_ID } } });
    await waitFor(async () => (await status(h)).stale === true, 'the server to read stale');
    // the change loads nothing: the running server keeps answering as it was
    expect(h.host.processes).toHaveLength(1);
    expect(h.host.terminated).toEqual([]);
    expect(await status(h)).toMatchObject({ model: QWEN_ID, state: 'ready' });
    expect(await correct(h)).toBe('A red fox in fresh snow at dawn.');

    await h.client.llm.restart();
    await waitFor(() => h.host.processes.length === 2, 'the restart');
    await waitFor(async () => (await status(h)).state === 'ready', 'the new model to be ready');

    const second = h.host.processes[1];
    expect(h.host.terminated).toEqual([first?.pid]);
    expect(argAfter(second?.launch.args ?? [], '-m')).toBe(join(h.root, 'llm', GEMMA_ID));
    // the projector in the same folder pairs with it
    expect(argAfter(second?.launch.args ?? [], '--mmproj')).toBe(
      join(h.root, 'llm', 'mmproj-F16.gguf'),
    );
    expect(await status(h)).toMatchObject({ model: GEMMA_ID, state: 'ready' });

    expect(await correct(h)).toBe('A red fox in fresh snow at dawn.');
    expect(h.host.chats.at(-1)?.pid).toBe(second?.pid);
    // Gemma 4's recommended values
    expect(h.host.chats.at(-1)?.body).toMatchObject({ temperature: 1, top_p: 0.95, top_k: 64 });
  });

  it('applies a sampling change to the next call with no restart, and keeps only departures', async () => {
    const h = await startLlm();
    await loadLlm(h);

    const saved = await h.client.settings.set({
      llm: { local: { models: { [QWEN_ID]: { temperature: 0.2, topK: 40 } } } },
    });
    expect(saved.llm.local?.models).toEqual({ [QWEN_ID]: { temperature: 0.2, topK: 40 } });
    await correct(h);
    expect(h.host.chats.at(-1)?.body).toMatchObject({ temperature: 0.2, top_k: 40, top_p: 0.8 });

    // a key set to the profile's own value is dropped; an emptied model leaves the table
    await h.client.settings.set({ llm: { local: { models: { [QWEN_ID]: { topK: 20 } } } } });
    expect((await h.client.settings.get()).llm.local?.models).toEqual({
      [QWEN_ID]: { temperature: 0.2 },
    });
    await h.client.settings.set({
      llm: { local: { models: { [QWEN_ID]: { temperature: 0.7 } } } },
    });
    expect((await h.client.settings.get()).llm.local?.models).toEqual({});

    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(h.host.processes).toHaveLength(1);
    expect(h.host.terminated).toEqual([]);
  });
});

describe('the layers on the card and the projector (the user’s picks)', () => {
  it('stores them, restarts a loaded server by itself with -ngl N, and forgets them on null', async () => {
    const h = await startLlm();
    placeGemma(h.root);
    await h.client.settings.set({ llm: { local: { active: GEMMA_ID } } });
    await loadLlm(h);
    expect(h.host.processes[0]?.launch.args.slice(-2)).toEqual(['-ngl', 'all']);

    await h.client.settings.set({
      llm: { local: { models: { [GEMMA_ID]: { gpuLayers: 12, projector: 'mmproj-F16.gguf' } } } },
    });
    const gemma = async () =>
      (await h.client.llm.installed()).models.find((model) => model.id === GEMMA_ID);
    expect(await gemma()).toMatchObject({
      layers: 34,
      overrides: { gpuLayers: 12, projector: 'mmproj-F16.gguf' },
    });
    // the helper was loaded: the change restarts it by itself, with no press
    await waitFor(() => h.host.processes.length === 2, 'the restart');
    expect(h.host.processes[1]?.launch.args.slice(-2)).toEqual(['-ngl', '12']);

    await h.client.settings.set({
      llm: { local: { models: { [GEMMA_ID]: { gpuLayers: null, projector: null } } } },
    });
    expect((await gemma())?.overrides).toEqual({});
  });
});

describe('a start that fails', () => {
  it('is failed with its reason, refuses the calls, and "try again" starts afresh', async () => {
    const h = await startLlm();
    h.host.scripts.push({ failWith: 'ggml_cuda: cudaMalloc failed: out of memory' });

    await h.client.memory.load({ targets: [{ llm: true }], to: 'vram' });
    await waitFor(async () => (await status(h)).state === 'failed', 'the start to fail');
    expect(await refusalOf(correct(h))).toMatchObject({
      code: 'LLM_UNAVAILABLE',
      data: { reason: 'failed' },
    });
    expect(h.host.processes).toHaveLength(1);
    expect(await status(h)).toMatchObject({ state: 'failed', reason: 'out-of-memory' });
    // the helper's row names the cause llm.log gave, in words the window reads («мало памʼяті»)
    expect(
      (await h.client.memory.status({})).parts.find((part) => part.role === 'llm'),
    ).toMatchObject({
      state: 'failed',
      error: { message: expect.stringContaining('out of memory') as string },
    });

    // «Спробувати знову»: a load lease starts a new process, the failure is forgotten
    const restarted = await h.client.llm.restart();
    expect(restarted.source).toBe('studio');
    await waitFor(async () => (await status(h)).state === 'ready', 'the restart');
    expect(h.host.processes).toHaveLength(2);
    expect(await correct(h)).toBe('A red fox in fresh snow at dawn.');
  });
});

describe('a restart of the helper', () => {
  it('is the memory’s start: the row reads loading, and «Скасувати» on it answers cancelled and ends the new process', async () => {
    const h = await startLlm();
    await loadLlm(h);
    h.host.scripts.push({ loadingPolls: 100_000 }); // the new server never gets ready on its own
    await h.client.llm.restart();
    await waitFor(async () => (await status(h)).state === 'starting', 'the restart to begin');
    const row = async () =>
      (await h.client.memory.status({})).parts.find((part) => part.key === 'llm');
    expect(await row()).toMatchObject({ state: 'loading' });

    expect(await h.client.memory.cancel({ key: 'llm' })).toEqual({ cancelled: true });
    await waitFor(async () => (await status(h)).state === 'stopped', 'the start to be ended');
    expect(h.host.processes).toHaveLength(2);
    expect(h.host.processes[1]?.exited).toBe(true);
    await waitFor(async () => (await row())?.state === 'absent', 'the row to read absent');
  });
});

describe('the source', () => {
  it('reads external with no actions when the helper moves there, stops nothing on the change, and the user’s unload ends the server', async () => {
    const h = await startLlm();
    await loadLlm(h);
    const first = h.host.processes[0];

    await h.client.settings.set({ llm: { source: 'external' } });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await status(h)).toMatchObject({ source: 'external', state: 'stopped' });
    expect(await refusalOf(h.client.llm.restart())).toMatchObject({ code: 'CONFLICT' });
    expect(h.host.terminated).toEqual([]);

    // a setting never loads or stops: back on the studio's server, the one that ran reads ready again
    await h.client.settings.set({ llm: { source: 'studio' } });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(h.host.processes).toHaveLength(1);
    expect(await status(h)).toMatchObject({ source: 'studio', state: 'ready' });

    await h.client.memory.unload({ targets: [{ llm: true }], to: 'none' });
    await waitFor(async () => (await status(h)).state === 'stopped', 'the unload');
    expect(h.host.terminated).toEqual([first?.pid]);
  });
});

describe('stopping the studio', () => {
  it('ends the llama-server it started and clears llm.json', async () => {
    const h = await startLlm();
    await loadLlm(h);
    const pid = h.host.processes[0]?.pid;
    await h.app.stop();
    expect(h.host.terminated).toEqual([pid]);
    expect(readFileSync(join(h.dataDir, 'run', 'llm.json'), 'utf8').trim()).toBe('null');
  });

  it('aborts a start still in progress first, so stopping never waits for the model to load', async () => {
    const h = await startLlm();
    h.host.scripts.push({ loadingPolls: 10_000 });
    await h.client.memory.load({ targets: [{ llm: true }], to: 'vram' });
    await waitFor(() => h.host.processes.length === 1, 'the start');
    const started = Date.now();
    await h.app.stop();
    expect(Date.now() - started).toBeLessThan(8000);
    expect(h.host.terminated).toHaveLength(1);
  });
});

/** The `llm` section of `config.json` as the file holds it now. */
const stored = (h: LlmHarness): Record<string, unknown> =>
  (
    JSON.parse(readFileSync(join(h.dataDir, 'config.json'), 'utf8')) as {
      llm: Record<string, unknown>;
    }
  ).llm;

describe('settings.set on the studio-run models', () => {
  it('shows the source and the models, marks the three keys live, and merges the models per model and per key, removing on null', async () => {
    const h = await startLlm({
      config: {
        source: 'studio',
        model: 'qwen',
        local: { active: QWEN_ID, models: { [QWEN_ID]: { temperature: 0.3 } } },
      },
    });
    expect((await h.client.settings.get()).llm).toMatchObject({
      source: 'studio',
      local: { active: QWEN_ID, models: { [QWEN_ID]: { temperature: 0.3 } } },
    });

    const saved = await h.client.settings.set({
      llm: {
        source: 'studio',
        local: {
          active: QWEN_ID,
          models: { [QWEN_ID]: { topP: 0.5 }, 'Other.gguf': { context: 4096 } },
        },
      },
    });
    expect(saved.llm.local?.models).toEqual({
      [QWEN_ID]: { temperature: 0.3, topP: 0.5 },
      'Other.gguf': { context: 4096 },
    });

    await h.client.settings.set({ llm: { local: { models: { 'Other.gguf': null } } } });
    // the old single server's model went into the servers' list with the section's first change
    expect(stored(h)).toMatchObject({
      servers: [{ model: 'qwen' }],
      local: { active: QWEN_ID, models: { [QWEN_ID]: { temperature: 0.3, topP: 0.5 } } },
    });
    expect(Object.keys((stored(h).local as { models: object }).models)).toEqual([QWEN_ID]);
  });

  it('forgets the active model on an empty string, and the helper then has no model', async () => {
    const h = await startLlm();
    await h.client.settings.set({ llm: { local: { active: '' } } });
    expect((await h.client.settings.get()).llm.local?.active).toBeUndefined();
    expect((stored(h).local as { active?: string }).active).toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await h.client.llm.server()).toMatchObject({ state: 'no-model' });
    expect(
      await refusalOf(h.client.prompt.correct({ positive: 'a fox', instruction: 'shorter' })),
    ).toMatchObject({ code: 'LLM_UNAVAILABLE', data: { reason: 'no-model' } });
    expect(h.host.processes).toHaveLength(0);
  });
});

// The processes the studio does not own or cannot end are core's: llm-supervisor-lifecycle.test.ts. Here the
// boot reaches them through the studio's real record and its fake machine.
describe('a studio that starts after a crash', () => {
  it('ends the server a crashed studio recorded (by the facts it recorded) and clears its record', async () => {
    const stale: ProcessFacts = {
      pid: 4343,
      parentPid: 1,
      exePath: 'E:\\MyStudio\\engines\\llama\\llama-server.exe',
      commandLine: 'llama-server.exe -m x.gguf --port 9250',
      startedAt: '2026-10-19T08:00:00.000Z',
    };
    const reused: ProcessFacts = { ...stale, pid: 4344, startedAt: '2026-10-19T08:30:00.000Z' };
    const h = await startLlm({
      before: (context) => {
        context.host.addForeign(stale, 9250);
        // a process on another port whose start time differs from what any record says: never ended
        context.host.addForeign({ ...reused, startedAt: '2026-10-19T09:30:00.000Z' }, 9251);
        mkdirSync(join(context.dataDir, 'run'), { recursive: true });
        writeFileSync(
          join(context.dataDir, 'run', 'llm.json'),
          JSON.stringify({
            pid: 4343,
            facts: stale,
            port: 9250,
            model: QWEN_ID,
            startedAt: stale.startedAt,
            logOffset: 0,
          }),
        );
      },
    });

    expect(h.host.terminated).toEqual([4343]);
    expect(readFileSync(join(h.dataDir, 'run', 'llm.json'), 'utf8').trim()).toBe('null');
    expect(await status(h)).toMatchObject({ state: 'stopped' });
    expect(h.host.processes).toHaveLength(0);
  });
});
