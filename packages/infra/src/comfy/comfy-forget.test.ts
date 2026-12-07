import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { makeComfyEngine } from './comfy-engine.ts';
import { loadFixture, prepareEngine, standIn } from './testing/engine-harness.ts';
import { startFakeComfy } from './testing/fake-comfy-server.ts';

import type { FakeComfy } from './testing/fake-comfy-server.ts';
import type { ComfyEngine } from './comfy-engine.ts';
import type { PreparedEngine } from './testing/engine-harness.ts';

let fake: FakeComfy | undefined;
let engine: ComfyEngine | undefined;
let prepared: PreparedEngine | undefined;
afterEach(async () => {
  await engine?.close();
  await fake?.close();
  await prepared?.clean();
  engine = undefined;
  fake = undefined;
  prepared = undefined;
});

describe('ComfyEngine.forget', () => {
  it("deletes the job's history entry and its files, and nothing of another job", async () => {
    const recorded = await loadFixture('load-save');
    fake = await startFakeComfy(recorded);
    prepared = await prepareEngine(recorded);
    const { engineDir, job } = prepared;
    engine = makeComfyEngine({ supervisor: standIn(fake.port), engineDir });
    await engine.run(job, new AbortController().signal, () => undefined);
    const prompted = fake.requests.find((request) => request.path === '/prompt');
    const promptId = (prompted?.body as { prompt_id: string }).prompt_id;
    const jobs = join(engineDir, 'output', 'onart');
    await mkdir(jobs, { recursive: true });
    await writeFile(join(jobs, `${job.jobId}_00002_.png`), 'left by a failed save');
    await writeFile(join(jobs, 'job_9999999999_00001_.png'), 'another job');
    await writeFile(join(engineDir, 'input', 'kept.png'), 'a queued job stages it');
    const staged = job.inputs.map((input) => input.name);

    await engine.forget?.({ jobId: job.jobId, inputs: staged });

    expect(fake.requests.find((request) => request.path === '/history')?.body).toEqual({
      delete: [promptId],
    });
    for (const name of staged) {
      expect(existsSync(join(engineDir, 'input', name))).toBe(false);
    }
    // the file its history reports, and the one named after the job
    expect(existsSync(join(engineDir, 'output', 'onart-rec_00001_.png'))).toBe(false);
    expect(existsSync(join(jobs, `${job.jobId}_00002_.png`))).toBe(false);
    expect(existsSync(join(jobs, 'job_9999999999_00001_.png'))).toBe(true);
    expect(existsSync(join(engineDir, 'input', 'kept.png'))).toBe(true);
    // the engine's in-memory log (`GET /internal/logs`) is cleared too
    expect(fake.requests.some((request) => request.path === '/onart/forget-logs')).toBe(true);
  });

  it("touches nothing while ComfyUI still runs the job's prompt, and forgets it all once that prompt is done", async () => {
    const recorded = await loadFixture('interrupt');
    fake = await startFakeComfy(recorded);
    prepared = await prepareEngine(recorded);
    const { engineDir, job } = prepared;
    engine = makeComfyEngine({
      supervisor: standIn(fake.port),
      engineDir,
      watchdogMs: 200,
      stallMs: 400,
    });
    const running = fake.keepRunning();
    // our side ends the run (the stall bound), ComfyUI goes on with the prompt
    await expect(
      engine.run(job, new AbortController().signal, () => undefined),
    ).rejects.toMatchObject({ code: 'ENGINE_FAILED', details: { kind: 'stalled' } });
    const promptId = (
      fake.requests.find((request) => request.path === '/prompt')?.body as {
        prompt_id: string;
      }
    ).prompt_id;
    const jobs = join(engineDir, 'output', 'onart');
    await mkdir(jobs, { recursive: true });
    const saved = join(jobs, `${job.jobId}_00001_.png`);
    await writeFile(saved, 'the prompt is in its metadata');
    const staged = job.inputs.map((input) => input.name);
    const trace = { jobId: job.jobId, inputs: staged };

    await expect(engine.forget?.(trace)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'busy' },
    });
    expect(fake.requests.some((request) => request.path === '/history')).toBe(false);
    expect(existsSync(saved)).toBe(true);
    for (const name of staged) {
      expect(existsSync(join(engineDir, 'input', name))).toBe(true);
    }

    running.finish();
    await engine.forget?.(trace);

    expect(fake.requests.find((request) => request.path === '/history')?.body).toEqual({
      delete: [promptId],
    });
    expect(existsSync(saved)).toBe(false);
    for (const name of staged) {
      expect(existsSync(join(engineDir, 'input', name))).toBe(false);
    }
  });

  it('removes the files also when the engine answers 500, and still rejects so the caller logs it', async () => {
    const recorded = await loadFixture('load-save');
    fake = await startFakeComfy(recorded);
    prepared = await prepareEngine(recorded);
    const { engineDir, job } = prepared;
    engine = makeComfyEngine({ supervisor: standIn(fake.port), engineDir });
    await engine.run(job, new AbortController().signal, () => undefined);
    const jobs = join(engineDir, 'output', 'onart');
    await mkdir(jobs, { recursive: true });
    await writeFile(join(jobs, `${job.jobId}_00001_.png`), 'the prompt is in its metadata');
    const staged = job.inputs.map((input) => input.name);
    fake.failHistory();

    await expect(engine.forget?.({ jobId: job.jobId, inputs: staged })).rejects.toThrow();

    for (const name of staged) {
      expect(existsSync(join(engineDir, 'input', name))).toBe(false);
    }
    expect(existsSync(join(jobs, `${job.jobId}_00001_.png`))).toBe(false);
  });
});
