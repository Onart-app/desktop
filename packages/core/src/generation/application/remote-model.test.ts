import { AppError, FrameSidecarSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { PROJECT, REQUEST, setupGeneration as setup } from '../../testing/generation-world.ts';

import type { EnginePart } from '../../memory/index.ts';
import type { GenerationRequest } from '@onart/contracts';

const REMOTE: GenerationRequest = { ...REQUEST, model: 'fake-remote', seeds: [7] };
const PART: EnginePart = { key: 'fake:0000000000000001', role: 'diffusion', class: 'UNETLoader' };

/** A hold the test releases by hand. */
const manualHold = () => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { hold: () => held, release };
};

/** Lets the lane and the run take their steps until `done` holds. */
const until = async (done: () => boolean): Promise<void> => {
  while (!done()) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

describe('generate.submit of a remote model', () => {
  it('refuses with no key, then the anonymous session, then an agent without the switch, and stores nothing', async () => {
    const refused = async (options: Parameters<typeof setup>[0], author?: 'agent:fern') => {
      const world = setup(options);
      const error: unknown = await world
        .submit({ ...REMOTE, ...(author === undefined ? {} : { author }) })
        .then(
          () => undefined,
          (reason: unknown) => reason,
        );
      expect(world.turns.rows).toEqual([]);
      expect(world.jobs.records).toEqual([]);
      expect(world.bus.events).toEqual([]);
      return error;
    };

    // every refusal at once: the key is the first to speak, then the session, then the agent
    const all = { sessionProjects: [PROJECT.id] };
    expect(await refused({ ...all, remote: { keyMissing: true } }, 'agent:fern')).toMatchObject({
      code: 'ENGINE_UNAVAILABLE',
      details: { reason: 'provider-key-missing' },
    });
    expect(await refused({ ...all, remote: {} })).toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'cloud-not-for-session' },
    });
    // an agent is answered as for a project that does not exist
    expect(await refused({ ...all, remote: {} }, 'agent:fern')).toMatchObject({
      code: 'NOT_FOUND',
      message: `No project ${PROJECT.id}`,
    });
    expect(await refused({ remote: {} }, 'agent:fern')).toMatchObject({
      code: 'FORBIDDEN',
      details: { reason: 'agent-cannot-spend' },
    });
  });

  it('lets the user, and an agent once the switch is on, and never asks the local model for either', async () => {
    const lead = setup({ remote: {} });
    expect((await lead.submit(REMOTE)).jobIds).toHaveLength(1);

    const agent = setup({ remote: {}, agentsMaySpend: true });
    expect((await agent.submit({ ...REMOTE, author: 'agent:fern' })).jobIds).toHaveLength(1);

    const local = setup({ remote: {}, sessionProjects: [PROJECT.id] });
    expect((await local.submit({ ...REQUEST, author: 'agent:fern' })).jobIds).toHaveLength(2);
  });

  it('keeps the seed and the request id the provider reports in the frame and its sidecar', async () => {
    const { submit, settle, frames, files } = setup({
      remote: { used: { seed: 4242, requestId: 'req-1' } },
    });

    await submit(REMOTE);
    await settle();

    const [frame] = frames.rows;
    expect(frame).toMatchObject({ seed: 4242, provider: { id: 'fal', requestId: 'req-1' } });
    const sidecar = files.disk.get('E:\\out\\red-scarf_remote_standard_s4242.json')?.text ?? '';
    expect(FrameSidecarSchema.parse(JSON.parse(sidecar))).toMatchObject({
      seed: 4242,
      provider: { id: 'fal', requestId: 'req-1' },
    });
  });

  it('asks the remote engine to forget what a job left in its folder when the job ends, and a local engine not', async () => {
    const { submit, settle, remoteEngine, engine } = setup({ remote: {} });
    await submit(REMOTE);
    await submit({ ...REQUEST, seeds: [3] });

    await settle();

    expect(remoteEngine.calls.forgotten).toHaveLength(1);
    expect(engine.calls.forgotten).toEqual([]);
  });

  it('answers the same request and seed from the gallery, and sends it again only when forced', async () => {
    const { submit, settle, remoteEngine } = setup({ remote: {} });
    await submit(REMOTE);
    await settle();

    const again = await submit(REMOTE);
    expect(again.cached).toHaveLength(1);
    await submit({ ...REMOTE, force: true });
    await settle();

    expect(remoteEngine.calls.runs).toHaveLength(2);
  });

  it('is not refused by ifNotLoaded: refuse, which refuses a local model that is not in memory', async () => {
    const { submit } = setup({ remote: {}, parts: [PART], absent: [PART.key] });

    await expect(submit({ ...REQUEST, ifNotLoaded: 'refuse' })).rejects.toMatchObject({
      code: 'MODEL_NOT_LOADED',
    });
    await expect(submit({ ...REMOTE, ifNotLoaded: 'refuse' })).resolves.toHaveProperty('turnId');
  });

  it('never jumps its equals as a loaded model: the local model whose parts are held goes first', async () => {
    const { submit, executor, settle, bus } = setup({ remote: {}, parts: [PART], seeds: [1, 2] });
    executor.pause();
    await submit(REMOTE); // arrived first
    await submit({ ...REQUEST, seeds: [3] });

    executor.resume();
    await settle();

    const started = bus.events.flatMap((event) =>
      event.type === 'job.updated' && event.data.state === 'starting' ? [event.data.model] : [],
    );
    expect(started).toEqual(['fake-model', 'fake-remote']);
  });
});

describe('the queue and a paid call', () => {
  it('lets a running remote job finish through a pause and sends one submit', async () => {
    const gate = manualHold();
    const { submit, executor, remoteEngine, jobs } = setup({ remote: { hold: gate.hold } });
    const { jobIds } = await submit(REMOTE);
    await until(() => remoteEngine.calls.runs.length === 1);

    executor.pause();
    gate.release();
    await until(() => jobIds.every((id) => jobs.findById(id)?.state === 'done'));

    expect(remoteEngine.calls.runs).toHaveLength(1);
    expect(executor.status()).toMatchObject({ paused: true, running: null });
    executor.resume();
  });

  it('holds what follows a remote job through the pause', async () => {
    const gate = manualHold();
    const { submit, executor, remoteEngine, engine, settle } = setup({
      remote: { hold: gate.hold },
    });
    await submit(REMOTE);
    await until(() => remoteEngine.calls.runs.length === 1);
    await submit({ ...REQUEST, seeds: [9] });

    executor.pause();
    gate.release();
    await until(() => executor.status().running === null);

    expect(engine.calls.runs).toHaveLength(0);
    executor.resume();
    await settle();
    expect(engine.calls.runs).toHaveLength(1);
  });

  it('fails a remote job interrupted, with its request id, when the studio stops under the call', async () => {
    const gate = manualHold();
    const { submit, executor, remoteEngine, engine, jobs } = setup({
      remote: { hold: gate.hold, progress: [{ phase: 'running', requestId: 'req-5' }] },
      seeds: [1],
    });
    const { jobIds } = await submit(REMOTE);
    const states = () => jobIds.map((id) => jobs.findById(id));
    await until(() => remoteEngine.calls.runs.length === 1);
    await until(() => states()[0]?.progress?.requestId === 'req-5');

    await executor.stop();

    expect(states()[0]).toMatchObject({
      state: 'failed',
      error: { code: 'PROVIDER_FAILED', details: { reason: 'interrupted', requestId: 'req-5' } },
    });
    expect(remoteEngine.calls.runs).toHaveLength(1);
    expect(engine.calls.runs).toEqual([]);
  });

  it.each([
    [
      'a provider failure',
      () =>
        new AppError('PROVIDER_FAILED', 'No credit', {
          details: { provider: 'fal', reason: 'balance' },
        }),
    ],
    [
      'an engine that reads as gone under the run',
      () => new AppError('ENGINE_UNAVAILABLE', 'gone'),
    ],
    [
      'an out-of-memory failure',
      () => new AppError('ENGINE_FAILED', 'oom', { details: { kind: 'oom' } }),
    ],
  ])(
    'fails a remote job on %s for good: no repeat, no local engine stop, no memory record',
    async (_name, failure) => {
      const { submit, settle, jobs, remoteEngine, engine, memory } = setup({
        remote: { fail: failure },
      });
      const { jobIds } = await submit(REMOTE);

      await settle();

      expect(jobIds.map((id) => jobs.findById(id)?.state)).toEqual(['failed']);
      expect(remoteEngine.calls.runs).toHaveLength(1);
      expect(remoteEngine.calls.stopped + engine.calls.stopped).toBe(0);
      expect(memory.asked).toEqual([]);
    },
  );
});
