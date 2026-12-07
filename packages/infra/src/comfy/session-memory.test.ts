import { afterEach, describe, expect, it } from 'vitest';

import { makeComfyEngine } from './comfy-engine.ts';
import { stashInputs, takePicture } from './session-memory.ts';
import { loadFixture, prepareEngine, standIn } from './testing/engine-harness.ts';
import { startFakeComfy } from './testing/fake-comfy-server.ts';

import type { EngineJob } from '@onart/contracts';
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

const PICTURE = Buffer.from('\u0089PNG session picture', 'latin1');
const KEY = `${'a'.repeat(64)}.png`;
const INPUT = { name: KEY, sha256: 'a'.repeat(64), source: 'E:\\in\\a.png', bytes: PICTURE };

/** A running fake and an engine on it, with one job already run. */
const ranJob = async (): Promise<{
  promptId: string;
  jobId: EngineJob['jobId'];
  engine: ComfyEngine;
}> => {
  const recorded = await loadFixture('load-save');
  fake = await startFakeComfy(recorded);
  prepared = await prepareEngine(recorded);
  engine = makeComfyEngine({ supervisor: standIn(fake.port), engineDir: prepared.engineDir });
  await engine.run(prepared.job, new AbortController().signal, () => undefined);
  const prompted = fake.requests.find((request) => request.path === '/prompt');
  return {
    promptId: (prompted?.body as { prompt_id: string }).prompt_id,
    jobId: prepared.job.jobId,
    engine,
  };
};

describe('the engine client of the session memory', () => {
  it('takes the picture the job kept once, and finds nothing after', async () => {
    const { promptId } = await ranJob();
    fake?.keepPicture(promptId, PICTURE);

    const taken = await takePicture(fake?.port ?? 0, promptId);

    expect(taken === undefined ? undefined : Buffer.from(taken)).toEqual(PICTURE);
    expect(await takePicture(fake?.port ?? 0, promptId)).toBeUndefined();
  });

  it('finds nothing for a prompt it never ran', async () => {
    await ranJob();

    expect(await takePicture(fake?.port ?? 0, 'no-such-prompt')).toBeUndefined();
  });

  it('stashes an input as raw bytes under its name, and refuses one that carries none', async () => {
    await ranJob();

    await stashInputs(fake?.port ?? 0, [INPUT]);
    const bare = { name: KEY, sha256: INPUT.sha256, source: INPUT.source };

    expect(fake?.stashed().get(KEY)).toEqual(PICTURE);
    await expect(stashInputs(fake?.port ?? 0, [bare])).rejects.toMatchObject({ code: 'INTERNAL' });
  });

  it('forgetAll drops every picture and every input the engine kept', async () => {
    const { promptId, engine: comfy } = await ranJob();
    await stashInputs(fake?.port ?? 0, [INPUT]);
    fake?.keepPicture(promptId, PICTURE);

    await comfy.forgetAll();

    expect(fake?.requests.find((request) => request.path === '/onart/forget-memory')?.body).toEqual(
      { all: true },
    );
    expect(fake?.stashed().size).toBe(0);
    expect(await takePicture(fake?.port ?? 0, promptId)).toBeUndefined();
    // the whole history, not the few prompts the driver still remembers
    expect(
      fake?.requests.find((request) => request.path === '/history' && request.method === 'POST')
        ?.body,
    ).toEqual({ clear: true });
  });

  it('forgetAll asks nothing of an engine that is not ready: a failed one holds nothing, and the session’s end does not hang on it', async () => {
    const { promptId } = await ranJob();
    const dead = makeComfyEngine({
      supervisor: {
        ...standIn(fake?.port ?? 0),
        status: () => ({ kind: 'comfy', state: 'failed', model: null }),
      },
      engineDir: prepared?.engineDir ?? '',
    });
    fake?.keepPicture(promptId, PICTURE);

    await dead.forgetAll();

    expect(fake?.requests.some((request) => request.path === '/onart/forget-memory')).toBe(false);
    await dead.close();
  });

  it("forget drops the job's take and the inputs its trace names from the engine's memory", async () => {
    const { promptId, jobId, engine: comfy } = await ranJob();
    await stashInputs(fake?.port ?? 0, [INPUT]);
    fake?.keepPicture(promptId, PICTURE);

    await comfy.forget?.({ jobId, inputs: [KEY] });

    expect(fake?.requests.find((request) => request.path === '/onart/forget-memory')?.body).toEqual(
      {
        promptIds: [promptId],
        keys: [KEY],
      },
    );
    expect(fake?.stashed().has(KEY)).toBe(false);
    expect(await takePicture(fake?.port ?? 0, promptId)).toBeUndefined();
  });
});
