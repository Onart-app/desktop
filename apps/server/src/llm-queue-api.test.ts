import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CLIENT_HEADER, FrameSchema, SPA_CLIENT_NAME, TERMINAL_JOB_STATES } from '@onart/contracts';
import { makeEngineRegistry } from '@onart/core';
import { makeStubEngine } from '@onart/infra';
import { safe } from '@orpc/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { makeFakeComfyEngine } from './testing/fake-comfy-engine.ts';
import { startFakeOpenAi } from './testing/fake-openai-server.ts';
import { noGpu } from './testing/no-gpu.ts';

import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

import { waitFor } from '@onart/contracts/testing';

import type { EngineSetupFactory } from './engines.ts';
import type { StudioApp } from './create-app.ts';
import type { FakeOpenAi } from './testing/fake-openai-server.ts';
import type { ApiContract, Frame, Job, LlmTask } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';

type Client = ContractRouterClient<ApiContract>;

const TMP = tmpdir();
const ANSWER = '<positive>A red fox in fresh snow at dawn.</positive>';

let dataDir: string;
const apps: StudioApp[] = [];
const fakes: FakeOpenAi[] = [];

beforeEach(() => {
  mkdirSync(TMP, { recursive: true });
  dataDir = mkdtempSync(join(TMP, 'server-llm-queue-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  await Promise.all(fakes.splice(0).map((fake) => fake.close()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

/**
 * The studio over a fake OpenAI server and a stub engine; `clientName` is the `x-onart-client` it speaks as. With
 * `held`, a frame stays running after its first step until `releaseFrames()`: the order a test needs, with no sleep to race.
 */
const startStudio = async (clientName = 'test', { held = false } = {}) => {
  const frames = Promise.withResolvers<undefined>();
  if (!held) {
    frames.resolve(undefined);
  }
  const fake = await startFakeOpenAi({ answer: ANSWER });
  fakes.push(fake);
  writeFileSync(
    join(dataDir, 'config.json'),
    JSON.stringify({ llm: { baseUrl: fake.baseUrl, model: 'qwen' } }),
  );
  const engines: EngineSetupFactory = ({ dataDir: root }) => {
    const engineDir = join(root, 'engine');
    return Promise.resolve({
      registry: makeEngineRegistry([
        {
          engine: makeFakeComfyEngine(engineDir),
          version: 'fake comfy',
          lock: 'lock.test',
          usesGpu: false,
        },
        {
          engine: makeStubEngine({
            engineDir,
            afterStep: (step) => (step === 1 ? frames.promise : Promise.resolve()),
          }),
          version: 'stub 1',
          lock: 'stub.1',
          usesGpu: false,
        },
      ]),
      status: () => ({ kind: 'comfy', state: 'stopped', model: null }),
    });
  };
  const app = createApp(await loadConfig({ dataDir, port: 0 }), { engines, gpu: noGpu });
  apps.push(app);
  const studio = await app.start();
  const clientAs = (name: string): Client => clientFor(studio.url, { [CLIENT_HEADER]: name });
  const client = clientAs(clientName);
  const [project] = await client.projects.list();
  if (project === undefined) {
    throw new Error('the studio has no project');
  }
  const thread = await client.threads.ensure({ projectId: project.id, slug: 'main' });
  const submit = (seeds: number[]) =>
    client.generate.submit({
      projectId: project.id,
      threadId: thread.id,
      model: 'stub',
      mode: 'pattern',
      prompt: 'a coin',
      profile: 'sketch',
      aspect: '4:5',
      seeds,
      author: 'user',
    });
  const releaseFrames = (): void => {
    frames.resolve(undefined);
  };
  // the user's own hands, for what an agent may not do (the gallery moves are his)
  return { fake, client, lead: clientAs(SPA_CLIENT_NAME), submit, project, releaseFrames };
};

const jobStates = async (client: Client, turnId: `trn_${string}`): Promise<string[]> =>
  (await client.jobs.list({ turnId })).reverse().map((job: Job) => job.state);

const allEnded = async (client: Client, turnId: `trn_${string}`): Promise<boolean> =>
  (await jobStates(client, turnId)).every((state) => TERMINAL_JOB_STATES.some((s) => s === state));

const chats = (fake: FakeOpenAi) =>
  fake.requests.filter((request) => request.url === '/v1/chat/completions');

const llmOf = async (client: Client): Promise<LlmTask[]> => (await client.queue.status()).llm;

const TASK = 'llm_0000000001';

describe('prompt.correct in the GPU queue', () => {
  it('waits behind the running frame, shows as a task, and runs before the next queued frame', async () => {
    const { fake, client, submit, releaseFrames } = await startStudio('test', { held: true });
    fake.holdChat = true;
    const turn = await submit([1, 2, 3]);
    await waitFor(async () => (await client.queue.status()).running !== null, 'the job to start');

    const call = client.prompt.correct({
      positive: 'a fox',
      instruction: 'make it warmer',
      taskId: TASK,
    });
    await waitFor(async () => (await llmOf(client)).length === 1, 'the LLM task to be listed');
    expect(await llmOf(client)).toMatchObject([
      { id: TASK, kind: 'prompt', state: 'waiting', label: 'prompt', author: 'agent' },
    ]);
    expect(chats(fake)).toHaveLength(0);
    releaseFrames();

    // the frame that runs ends; no new frame starts, the call goes first
    await waitFor(() => chats(fake).length === 1, 'the chat to reach the LLM server');
    expect(await jobStates(client, turn.turnId)).toEqual(['done', 'queued', 'queued']);
    expect(await llmOf(client)).toMatchObject([{ id: TASK, state: 'running' }]);
    expect((await llmOf(client))[0]?.startedAt).toEqual(expect.any(String));

    fake.releaseChats();
    expect((await call).positive).toBe('A red fox in fresh snow at dawn.');
    // no cool-down: the task is gone with the answer and the frames go on at once
    await waitFor(() => allEnded(client, turn.turnId), 'the turn to end');
    expect(await jobStates(client, turn.turnId)).toEqual(['done', 'done', 'done']);
    expect(await llmOf(client)).toEqual([]);
  });

  it('labels the task by its kind, never a line of the prompt, and the SPA is the user', async () => {
    const { fake, client } = await startStudio('web');
    fake.holdChat = true;

    const call = client.prompt.correct({ positive: '\n  a very quiet harbour at dusk\nsecond' });
    await waitFor(() => chats(fake).length === 1, 'the chat to reach the LLM server');
    expect(await llmOf(client)).toMatchObject([
      { kind: 'prompt', state: 'running', label: 'prompt', author: 'user' },
    ]);
    expect(JSON.stringify(await llmOf(client))).not.toContain('harbour');
    expect((await llmOf(client))[0]?.id).toMatch(/^llm_[0-9a-hjkmnp-tv-z]{10}$/);

    fake.releaseChats();
    await call;
    expect(await llmOf(client)).toEqual([]);
  });

  it('aborts a running call with llm.cancel: the LLM server sees the request dropped', async () => {
    const { fake, client } = await startStudio();
    fake.holdChat = true;
    const call = client.prompt.correct({ positive: 'a fox', taskId: TASK });
    const refused = refusalOf(call);
    await waitFor(() => chats(fake).length === 1, 'the chat to reach the LLM server');

    expect(await client.llm.cancel({ id: TASK })).toEqual({ cancelled: true });

    expect((await refused).code).toBe('CANCELLED');
    await waitFor(() => fake.abortedChats === 1, 'the chat to be aborted');
    // the task is gone with the call: nothing cools down, so there is nothing left to take off
    expect(await llmOf(client)).toEqual([]);
    expect(await client.llm.cancel({ id: TASK })).toEqual({ cancelled: false });
  });

  it('a pause drops the running call’s request at the LLM server and holds the call; resume asks again and the caller gets its answer', async () => {
    const { fake, client } = await startStudio();
    fake.holdChat = true;
    const call = client.prompt.correct({ positive: 'a fox', taskId: TASK });
    await waitFor(() => chats(fake).length === 1, 'the chat to reach the LLM server');

    await client.queue.pause();
    await waitFor(() => fake.abortedChats === 1, 'the chat to be aborted');
    await waitFor(async () => (await llmOf(client))[0]?.state === 'waiting', 'the call to wait');
    expect(chats(fake)).toHaveLength(1); // nothing asked again while paused

    await client.queue.resume();
    await waitFor(() => chats(fake).length === 2, 'the call to ask again');
    fake.releaseChats();
    expect((await call).positive).toContain('red fox');
    expect(await llmOf(client)).toEqual([]);
  });

  it('aborts a running call when the caller drops the request: the LLM server sees it dropped and the queue moves on', async () => {
    const { fake, client, submit } = await startStudio();
    fake.holdChat = true;
    const controller = new AbortController();
    const call = client.prompt.correct(
      { positive: 'a fox', taskId: TASK },
      { signal: controller.signal },
    );
    const dropped = safe(call);
    await waitFor(() => chats(fake).length === 1, 'the chat to reach the LLM server');
    expect(await llmOf(client)).toMatchObject([{ id: TASK, state: 'running' }]);

    controller.abort();

    expect((await dropped).error).toBeDefined();
    await waitFor(() => fake.abortedChats === 1, 'the chat to be aborted');
    // no cool-down: a frame submitted now starts at once
    const turn = await submit([1]);
    await waitFor(() => allEnded(client, turn.turnId), 'the turn to end');
    expect(await jobStates(client, turn.turnId)).toEqual(['done']);
    expect(await llmOf(client)).toEqual([]);
  });

  it('counts a call to the LLM as work: the gallery cannot move while one runs', async () => {
    const { fake, client, lead } = await startStudio();
    fake.holdChat = true;
    const to = join(dataDir, 'moved-gallery');
    const call = client.prompt.correct({ positive: 'a fox', taskId: TASK });
    await waitFor(() => chats(fake).length === 1, 'the chat to reach the LLM server');

    const running = await safe(lead.gallery.move({ to }));
    expect(running.error).toMatchObject({ code: 'CONFLICT', data: { reason: 'busy' } });

    fake.releaseChats();
    await call;
    await waitFor(async () => (await llmOf(client)).length === 0, 'the LLM task to leave the list');
    expect((await safe(lead.gallery.move({ to }))).error).toBeNull();
  });
});

describe('prompt.describe in the GPU queue', () => {
  it('goes through the lease too, labelled by its kind', async () => {
    const { fake, client, submit, project } = await startStudio();
    await submit([1]);
    let frame: Frame | undefined;
    await waitFor(async () => {
      const page = await client.frames.list({ projectId: project.id, status: 'active', limit: 5 });
      frame = page.items[0] === undefined ? undefined : FrameSchema.parse(page.items[0]);
      return frame !== undefined;
    }, 'the first frame to be active');
    fake.answer = JSON.stringify({ positive: 'A gold coin.', note: 'Монета.' });
    fake.holdChat = true;

    const call = client.prompt.describe({ frameId: frame?.id ?? 'frm_0000000000', taskId: TASK });
    await waitFor(() => chats(fake).length === 1, 'the chat to reach the LLM server');
    expect(await llmOf(client)).toMatchObject([
      { id: TASK, kind: 'describe', state: 'running', label: 'describe', author: 'agent' },
    ]);

    fake.releaseChats();
    expect((await call).positive).toBe('A gold coin.');
    await waitFor(async () => (await llmOf(client)).length === 0, 'the LLM task to leave the list');
  });
});
