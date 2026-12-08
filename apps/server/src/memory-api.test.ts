import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CLIENT_HEADER, JobSchema } from '@onart/contracts';
import { safe } from '@orpc/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { QWEN } from './testing/hub-world.ts';
import { loadLlm } from './testing/llm-load.ts';
import { startLlm, useLlmWorld } from './testing/llm-world.ts';
import { memoryRig } from './testing/memory-rig.ts';
import { ctl, useWorldKit } from './testing/world/world-kit.ts';
import { clientFor, sandboxThread } from './testing/studio-world.ts';

import { waitFor } from '@onart/contracts/testing';

import type { StudioApp } from './create-app.ts';
import type { ApiContract, ModelMemory } from '@onart/contracts';
import type { MissingFiles } from '@onart/core';
import type { ContractRouterClient } from '@orpc/contract';

type Client = ContractRouterClient<ApiContract>;

let dataDir: string;
const apps: StudioApp[] = [];

useLlmWorld();
const kit = useWorldKit();

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-memory-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

/** One missing model file, as the files guard names it. */
type MissingFile = Awaited<ReturnType<MissingFiles>>[number];

/** The memory the fake llama-server takes on the card while it runs. */
const LLM_MB = 2_500;

/** A studio on port 0 over `memoryRig` (`lead` speaks as the SPA, `agent` as an agent named `test`). */
const start = async (
  options: {
    files?: { missing: MissingFile | undefined };
    /** Held after each sampler step of the stub: a test keeps a frame running until it lets it go. */
    afterStep?: (step: number) => Promise<void>;
    /** Runs at each reading of the card, which a submit makes after it chose its parts and before it enqueues its job. */
    duringSubmit?: () => Promise<void>;
    /** The failure the stub plays for a job (see `memoryRig`). */
    fail?: Parameters<typeof memoryRig>[2];
    /** A cut-out model file the user picked: without one no cut-out would run, so the memory lists no cut-out part. */
    cutout?: true;
  } = {},
) => {
  if (options.cutout === true) {
    mkdirSync(join(dataDir, 'models', 'background_removal'), { recursive: true });
    writeFileSync(join(dataDir, 'models', 'background_removal', 'mine.pth'), 'weights');
  }
  const { card, gpu, engines } = memoryRig(options.afterStep, options.duringSubmit, options.fail);
  const files = options.files ?? { missing: undefined };
  const app = createApp(await loadConfig({ dataDir, port: 0 }), {
    engines,
    gpu,
    missingFiles: () => Promise.resolve(files.missing === undefined ? [] : [files.missing]),
  });
  apps.push(app);
  const studio = await app.start();
  const link = (client: string) => clientFor(studio.url, { [CLIENT_HEADER]: client });
  const lead = link('web');
  const agent = link('test');
  if (options.cutout === true) {
    await lead.settings.set({ helpers: { cutout: 'mine.pth' } });
  }
  const [project] = await lead.projects.list();
  const thread = await lead.threads.ensure({
    projectId: project?.id ?? 'prj_0000000000',
    slug: 'coins',
  });
  const submit = (client: Client) =>
    client.generate.submit({
      projectId: project?.id ?? 'prj_0000000000',
      threadId: thread.id,
      model: 'stub',
      mode: 'pattern',
      prompt: 'a coin',
      seeds: [1],
    });
  return { lead, agent, card, files, submit };
};

/** A client of a studio at `url` that speaks as the SPA (`web`): its `memory.status { models }` sets the chosen set. */
const webAt = (url: string): Client => clientFor(url);

/** The stub's diffusion part in one reading (the part is chosen by `memory.status`'s `models`). */
const stubPart = (reading: ModelMemory) =>
  reading.parts.find((part) => part.role === 'diffusion' && part.models.includes('stub'));

/** The contract code of a refused call's error, or undefined. */
const codeOfError = (error: unknown): string | undefined =>
  typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : undefined;

/** A studio with the stub model loaded, placed `to`, and its frame running until `letGo` (it plays `fail`, if given). */
const startWithFrameRunning = async (
  to: 'vram' | 'auto',
  fail?: Parameters<typeof memoryRig>[2],
  cutout?: true,
) => {
  let letGo: () => void = () => undefined;
  const frameHeld = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  const { lead, card, submit } = await start({
    afterStep: (step) => (step === 1 ? frameHeld : Promise.resolve()),
    fail,
    ...(cutout === undefined ? {} : { cutout }),
  });
  await lead.memory.load({ targets: [{ model: 'stub' }], to });
  await waitFor(
    async () => stubPart(await lead.memory.status({ models: ['stub'] }))?.state === 'loaded',
    'the stub model to load',
  );
  const frame = await submit(lead);
  await waitFor(async () => (await lead.queue.status()).running !== null, 'the frame to run');
  return { lead, card, frame, letGo };
};

describe('the model memory over the typed client', () => {
  it('refuses a load of missing model files and loads nothing, then the user loads the model, sees its cause, generates and unloads it', async () => {
    const { lead, files, submit } = await start();
    await lead.memory.status({ models: ['stub'] });
    files.missing = { role: 'diffusion', variant: 'int8', name: 'stub.safetensors' };
    const refused = await safe(lead.memory.load({ targets: [{ model: 'stub' }], to: 'vram' }));
    expect(codeOfError(refused.error)).toBe('CONFLICT');
    expect(stubPart(await lead.memory.status({}))?.state).toBe('absent');

    files.missing = undefined;
    const answer = await lead.memory.load({ targets: [{ model: 'stub' }], to: 'vram' });
    expect(answer).toMatchObject({ refused: [] });
    expect(answer.started).toHaveLength(1);
    await waitFor(
      async () => stubPart(await lead.memory.status({}))?.state === 'loaded',
      'the stub model to load',
    );
    expect(stubPart(await lead.memory.status({}))?.cause).toMatchObject({ kind: 'user' });

    const result = await submit(lead);
    await waitFor(async () => {
      const jobs = await lead.jobs.list({ turnId: result.turnId });
      return jobs.every((job) => job.state === 'done');
    }, 'the turn to finish');

    await lead.memory.unload({ targets: [{ model: 'stub' }], to: 'none' });
    await waitFor(
      async () => stubPart(await lead.memory.status({}))?.state === 'absent',
      'the stub model to unload',
    );
  });

  it('a load without a placement takes the place chosen for the part; the switch has no say, a place change follows on the held part, an explicit `to` stores nothing', async () => {
    const { lead, agent } = await start();
    const placed = async () => {
      const part = stubPart(await lead.memory.status({ models: ['stub'] }));
      return { placement: part?.placement, where: part?.where, state: part?.state };
    };
    expect(await placed()).toMatchObject({ where: 'auto', placement: null, state: 'absent' }); // «Авто» by default
    await lead.settings.set({ memory: { groupWhere: { diffusion: 'ram' } } });
    expect(await placed()).toMatchObject({ where: 'ram', placement: null, state: 'absent' }); // nothing loads by itself

    await lead.memory.load({ targets: [{ model: 'stub' }] });
    await waitFor(async () => (await placed()).state === 'loaded', 'the stub model to load');
    expect(await placed()).toMatchObject({ placement: 'ram', where: 'ram' });

    // the switch is another setting: its flip re-places nothing; the place's change reaches the held part with no move
    await lead.settings.set({ memory: { autoLoad: { diffusion: true } } });
    expect(await placed()).toMatchObject({ placement: 'ram', where: 'ram', state: 'loaded' });
    await lead.settings.set({ memory: { groupWhere: { diffusion: 'vram' } } });
    expect(await placed()).toMatchObject({ placement: 'vram', where: 'vram', state: 'loaded' });

    // an agent's explicit placement is honoured as a one-off
    await agent.memory.load({ targets: [{ model: 'stub' }], to: 'ram' });
    await waitFor(async () => (await placed()).placement === 'ram', 'the one-off placement');
    expect((await placed()).where).toBe('vram');
  });

  it('a load asked while a frame runs answers at once, reads waiting, and lands after the frame at any number of presses', async () => {
    const { lead, frame, letGo } = await startWithFrameRunning('vram');

    // the frame still runs, and both presses are answered: `started` means taken, not begun
    const upscaler = { postprocess: 'upscale-2048' } as const;
    const answers = [
      await lead.memory.load({ targets: [upscaler], to: 'vram' }),
      await lead.memory.load({ targets: [upscaler], to: 'vram' }),
    ];
    expect(answers.map((answer) => answer.refused)).toEqual([[], []]);
    expect(answers[0]?.started).toHaveLength(1);
    const post = async () =>
      (await lead.memory.status({})).parts.find((part) => part.role === 'upscaler');
    expect((await post())?.state).toBe('waiting');
    expect((await lead.queue.status()).running).not.toBeNull();

    letGo();
    await waitFor(async () => (await post())?.state === 'loaded', 'the upscaler to load');
    const jobs = await lead.jobs.list({ turnId: frame.turnId });
    expect(jobs.map((job) => job.state)).toEqual(['done']);
    const parts = (await lead.memory.status({})).parts;
    expect(parts.filter((part) => part.state === 'failed')).toEqual([]);
  });

  it('a cancel of a load that waits for the frame is no failure, and a load not cancelled still ends loaded', async () => {
    const { lead, letGo } = await startWithFrameRunning('vram', undefined, true);

    const [dropped, kept] = [
      await lead.memory.load({ targets: [{ postprocess: 'upscale-2048' }], to: 'vram' }),
      await lead.memory.load({ targets: [{ postprocess: 'cutout' }], to: 'vram' }),
    ];
    const [droppedKey] = dropped.started;
    const [keptKey] = kept.started;
    if (droppedKey === undefined || keptKey === undefined) {
      throw new Error('a load answered with no part started');
    }
    const stateOf = async (key: string) =>
      (await lead.memory.status({})).parts.find((part) => part.key === key)?.state;
    expect(await stateOf(droppedKey)).toBe('waiting');
    expect(await stateOf(keptKey)).toBe('waiting');

    expect(await lead.memory.cancel({ key: droppedKey })).toEqual({ cancelled: true });
    letGo();
    await waitFor(
      async () => (await stateOf(keptKey)) === 'loaded',
      'the load not cancelled to land',
    );
    expect(await stateOf(droppedKey)).toBe('absent');
    const parts = (await lead.memory.status({})).parts;
    expect(parts.filter((part) => part.state === 'failed')).toEqual([]);
  });

  it('a load that waited for a frame finds the parts of that frame free at its turn, and steps them aside for its room', async () => {
    const { lead, card, letGo } = await startWithFrameRunning('auto');
    // the card is full of the frame's own part: only stepping it aside makes the room (the upscaler needs its 1.5 GB reserve at least)
    const reading = await lead.memory.status({});
    card.freeMb = (stubPart(reading)?.vramMb ?? 0) + 1_000;

    await lead.memory.load({ targets: [{ postprocess: 'upscale-2048' }], to: 'vram' });
    letGo();
    await waitFor(
      async () =>
        (await lead.memory.status({})).parts.find((part) => part.role === 'upscaler')?.state ===
        'loaded',
      'the upscaler to load',
    );
    expect(stubPart(await lead.memory.status({}))).toMatchObject({
      place: 'ram',
      cause: { kind: 'room' },
    });
  });

  it("keeps a submit's rows through a status poll between its reading and its enqueue: the job ends, it does not fail `unknown-part`", async () => {
    let poll = () => Promise.resolve();
    const { lead, agent, submit } = await start({ duringSubmit: () => poll() });
    await lead.settings.set({ memory: { autoLoad: { diffusion: true, llm: false, aux: false } } });
    await lead.memory.status({ models: [] }); // the model is in the table only through the submit
    poll = async () => {
      poll = () => Promise.resolve(); // once: the poll reads the card too
      await lead.memory.status({});
    };
    const { turnId } = await submit(agent);
    await waitFor(
      async () => (await lead.jobs.list({ turnId })).every((job) => job.state === 'done'),
      'the job to end done',
    );
  });

  it("steps the failed job's own parts to RAM after an out-of-memory failure, though a status poll marked them in use", async () => {
    let attempts = 0; // only the first attempt runs out of memory
    const { lead, frame, letGo } = await startWithFrameRunning('vram', () =>
      attempts++ === 0 ? { kind: 'oom', atStep: 2 } : undefined,
    );
    expect(stubPart(await lead.memory.status({ models: ['stub'] }))?.use).toMatchObject({
      kind: 'job',
    });

    letGo();
    await waitFor(
      async () =>
        (await lead.jobs.list({ turnId: frame.turnId })).every((job) => job.state === 'done'),
      'the frame to run again and end done',
    );
    const reading = await lead.memory.status({ models: ['stub'] });
    expect(reading.transitions.some((change) => change.cause.kind === 'recovery')).toBe(true);
  });

  it('starts the engine with no job and loads no model, and a stop then reaches it', async () => {
    const { lead } = await start();
    expect(await lead.system.startEngine()).toEqual({ started: ['stub'] });
    const parts = (await lead.memory.status({ models: ['stub'] })).parts;
    expect(parts.filter((part) => part.state !== 'absent')).toEqual([]);
    expect(await lead.system.stopEngine()).toEqual({ stopped: ['stub'] });
  });

  it('«Вивантажити все» unloads every model and leaves the engine running', async () => {
    const { lead } = await start();
    await lead.memory.status({ models: ['stub'] });
    await lead.system.startEngine();
    await lead.memory.load({ targets: [{ model: 'stub' }], to: 'vram' });
    await waitFor(
      async () => stubPart(await lead.memory.status({}))?.state === 'loaded',
      'the stub model to load',
    );

    await lead.memory.unload({ targets: 'all' });
    await waitFor(
      async () => stubPart(await lead.memory.status({}))?.state === 'absent',
      'the stub model to unload',
    );

    expect(await lead.system.stopEngine()).toEqual({ stopped: ['stub'] }); // it was still up to be stopped
  });

  it("keeps the user's chosen set when an agent names other models: they only narrow its own answer", async () => {
    const { lead, agent } = await start();
    await lead.memory.status({ models: ['stub'] });
    // the agent looks at nothing in particular: its answer carries no stub part, the user's choice stays
    expect(stubPart(await agent.memory.status({ models: [] }))).toBeUndefined();
    expect(stubPart(await lead.memory.status({}))?.chosen).toBe(true);
    // the user chooses nothing; the agent still sees the stub it names, and the user's window does not list it after
    await lead.memory.status({ models: [] });
    expect(stubPart(await agent.memory.status({ models: ['stub'] }))?.state).toBe('absent');
    expect(stubPart(await lead.memory.status({}))).toBeUndefined();
  });

  it("peeks at the parts of every installed model without choosing them: the user's chosen set and the agent's door stay as they were", async () => {
    const { lead, agent } = await start();
    await lead.memory.status({ models: [] });
    // the user peeks: the stub is listed whole (`installed` is every model `models.list` lists, or the named ones) ...
    expect(stubPart(await lead.memory.status({ peek: 'installed' }))?.state).toBe('absent');
    expect(stubPart(await lead.memory.status({ peek: ['stub'] }))?.state).toBe('absent');
    // ... and the chosen set is as he left it: nothing «Завантажити все» would load
    expect(stubPart(await lead.memory.status({}))).toBeUndefined();
    expect(stubPart(await agent.memory.status({ peek: 'installed' }))).toBeDefined();
    // a peek of no model lists none, and one that names a model beside `models` is refused
    expect(stubPart(await lead.memory.status({ peek: [] }))).toBeUndefined();
    const refused = await safe(lead.memory.status({ models: ['stub'], peek: 'installed' }));
    expect(refused.error).toBeDefined();
  });

  it('moves the diffusion part to RAM when the LLM loads, then a frame waits with the LLM named as the holder', async () => {
    const { card, gpu, engines } = memoryRig();
    const h = await startLlm({ engines, gpu });
    card.takenMb = () => (h.host.processes.length > h.host.terminated.length ? LLM_MB : 0);
    const { project, thread } = await sandboxThread(h.client, 'room');
    await h.client.memory.load({ targets: [{ model: 'stub' }], to: 'auto' });
    await waitFor(
      async () => stubPart(await h.client.memory.status({}))?.place === 'vram',
      'the stub model in VRAM',
    );

    // the card is short by less than the stub's part holds: the LLM load steps it to RAM first
    const need = (await h.client.llm.installed()).models[0]?.needMb ?? 0;
    card.freeMb = need - 300 + 1024;
    expect(await loadLlm(h)).toMatchObject({ refused: [] });
    const moved = stubPart(await h.client.memory.status({}));
    expect(moved).toMatchObject({ state: 'loaded', place: 'ram', cause: { kind: 'room' } });

    // the LLM keeps the card: less than the working room is free, so the frame waits and names the LLM
    card.freeMb = 3_000 + LLM_MB;
    await h.client.generate.submit({
      projectId: project.id,
      threadId: thread.id,
      model: 'stub',
      mode: 'pattern',
      prompt: 'a coin',
      seeds: [1],
    });
    // the room that holds the frame rides the job's events (the job row keeps no reason)
    const roomOf = () =>
      h
        .events('job.updated')
        .map((event) => JobSchema.parse(event.data))
        .findLast((job) => job.state === 'waiting_gpu' && job.waitingFor?.kind === 'room')
        ?.waitingFor;
    await waitFor(() => Promise.resolve(roomOf() !== undefined), 'the room to be judged');
    const waitingFor = roomOf();
    const holders = waitingFor?.kind === 'room' ? waitingFor.room.holders : [];
    expect(holders.map((holder) => holder.who)).toContain('llm');
    // the gate counts the card as the status bar does: the others' figure is the same, no part is taken twice
    const bar = (await h.client.memory.status({})).gpu;
    expect(holders.find((holder) => holder.who === 'others')?.mb ?? 0).toBe(bar?.othersMb);
  });

  it('lists a chosen model with its parts and its place before any job has asked for them', async () => {
    const one = await kit.start('memory');
    const reading = await one.world.client.memory.status({ models: [QWEN] });
    const ours = reading.parts.filter((part) => part.models.includes(QWEN));
    expect(ours.map((part) => part.role).sort()).toEqual(['diffusion', 'textEncoder', 'vae']);
    expect(ours.map((part) => [part.chosen, part.state])).toEqual(ours.map(() => [true, 'absent']));
    // the procedures a press would run belong to every chosen set, on the chosen model's engine: the cut-out's crown is not on this PC,
    // so no cut-out would run and none is listed
    const procedures = reading.parts.filter((part) => ['upscaler', 'cutout'].includes(part.role));
    expect(procedures.map((part) => part.role)).toEqual(['upscaler']);
    // it runs on a model file of its own, so its row carries that file's weight
    expect(procedures.map((part) => [part.sizeFrom, (part.sizeMb ?? 0) > 0])).toEqual([
      ['file', true],
    ]);
  }, 60_000);

  it('starts the stub model loading with a frame running and another waiting, with no reset first', async () => {
    const one = await kit.start('memory');
    await ctl(one.info.control, 'POST', '/control/preset/memory/in-use');
    const waiting = await ctl(one.info.control, 'POST', '/control/preset/memory/waiting-model');
    expect(waiting.status).toBe(200);

    const answer = await ctl(one.info.control, 'POST', '/control/preset/memory/loading');

    expect([answer.status, answer.status === 200 ? '' : answer.body]).toEqual([200, '']);
    const reading = await one.world.client.memory.status({ models: ['stub'] });
    expect(stubPart(reading)).toMatchObject({ state: 'loading' });
  }, 60_000);

  it('raises the engine-exit alert also while another model is the chosen one: the crash empties the one GPU process', async () => {
    const one = await kit.start('memory');
    await webAt(one.world.studio.url).memory.status({ models: [QWEN] }); // the panel chose Qwen-Image; the frames are the stub's
    const answer = await ctl(one.info.control, 'POST', '/control/preset/memory/engine-exit');
    expect([answer.status, answer.status === 200 ? '' : answer.body]).toEqual([200, '']);
    const exited = await one.world.client.memory.status({ models: ['stub'] });
    expect(stubPart(exited)).toMatchObject({ state: 'absent', cause: { kind: 'engine-exit' } });
    expect(exited.engine?.alert).toMatchObject({ by: 'crash', waiting: 2 });
    // the user's window (Qwen chosen) still lists the stub part the frames wait for: «Завантажити потрібне» loads it
    const lead = await webAt(one.world.studio.url).memory.status({ models: [QWEN] });
    expect(stubPart(lead)).toMatchObject({ chosen: false, state: 'absent', neededBy: 1 });
  }, 60_000);
});
