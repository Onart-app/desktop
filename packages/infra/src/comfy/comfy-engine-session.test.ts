import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { makeComfyEngine } from './comfy-engine.ts';
import { buildPostProcessJob } from './postprocess-graphs.ts';
import { loadFixture, prepareEngine, standIn } from './testing/engine-harness.ts';
import { startFakeComfy } from './testing/fake-comfy-server.ts';

import type { EngineJob, EnginePostJob } from '@onart/contracts';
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

const SOURCE = Buffer.from('\u0089PNG the session source', 'latin1');
const PICTURE = Buffer.from('\u0089PNG the session result', 'latin1');
const NAME = 'rec-small.png';

/** A fake and an engine on it, with a job over the recorded graph, marked `session`, whose one input carries its bytes. */
const sessionWorld = async (): Promise<{
  comfy: ComfyEngine;
  job: EngineJob;
  engineDir: string;
}> => {
  const recorded = await loadFixture('load-save');
  fake = await startFakeComfy(recorded);
  prepared = await prepareEngine(recorded);
  const comfy = makeComfyEngine({
    supervisor: standIn(fake.port),
    engineDir: prepared.engineDir,
  });
  engine = comfy;
  const [input] = prepared.job.inputs;
  const job: EngineJob = {
    ...prepared.job,
    session: true,
    inputs: [
      {
        name: NAME,
        sha256: createHash('sha256').update(SOURCE).digest('hex'),
        source: input?.source ?? 'E:\\sealed',
        bytes: SOURCE,
      },
    ],
  };
  return { comfy, job, engineDir: prepared.engineDir };
};

/** Every file under the engine's `input` and `output` folders. */
const diskOf = (engineDir: string): string[] =>
  ['input', 'output'].flatMap((folder) =>
    existsSync(join(engineDir, folder))
      ? readdirSync(join(engineDir, folder), { recursive: true }).map(String)
      : [],
  );

describe('a session job on the ComfyUI engine (the anonymous session in the engine memory)', () => {
  it('stashes its inputs, posts the memory variant of the graph, takes the picture and touches no folder or history', async () => {
    const { comfy, job, engineDir } = await sessionWorld();
    fake?.keepPictureForNextPrompt(PICTURE);
    const before = diskOf(engineDir);

    const result = await comfy.run(job, new AbortController().signal, () => undefined);

    expect(result.picture === undefined ? undefined : Buffer.from(result.picture)).toEqual(PICTURE);
    expect(result.outputs).toEqual([]);
    expect(fake?.stashed().get(NAME)).toEqual(SOURCE);
    const prompt = fake?.requests.find((request) => request.path === '/prompt')?.body as {
      prompt: unknown;
    };
    expect(prompt.prompt).toEqual({
      '1': { class_type: 'OnartLoadMemory', inputs: { image: NAME } },
      '2': { class_type: 'OnartSaveMemory', inputs: { images: ['1', 0] } },
    });
    expect(diskOf(engineDir)).toEqual(before);
    expect(fake?.requests.filter((request) => request.path.startsWith('/history'))).toEqual([]);
    // popped: the engine's memory holds no copy of the picture any more
    expect(
      fake?.requests.filter((request) => request.path.startsWith('/onart/take/')),
    ).toHaveLength(1);
  });

  it('stashes again on a second run: a retry after a forget finds its inputs', async () => {
    const { comfy, job } = await sessionWorld();
    const signal = new AbortController().signal;
    fake?.keepPictureForNextPrompt(PICTURE);
    await comfy.run(job, signal, () => undefined);
    await comfy.forget?.({ jobId: job.jobId, inputs: [NAME] });
    expect(fake?.stashed().size).toBe(0);
    fake?.keepPictureForNextPrompt(PICTURE);

    await comfy.run(job, signal, () => undefined);

    expect(fake?.stashed().get(NAME)).toEqual(SOURCE);
  });

  it('returns no picture when the graph kept none, and refuses an input without bytes', async () => {
    const { comfy, job } = await sessionWorld();
    const signal = new AbortController().signal;

    const none = await comfy.run(job, signal, () => undefined);
    expect(none.picture).toBeUndefined();

    const [input] = job.inputs;
    const bare = { ...job, inputs: input === undefined ? [] : [{ ...input, bytes: undefined }] };
    await expect(comfy.run(bare, signal, () => undefined)).rejects.toMatchObject({
      code: 'INTERNAL',
    });
  });

  it('runs a session post-processing job from memory too, the memory variant of its graph', async () => {
    const { comfy, engineDir } = await sessionWorld();
    const sha = createHash('sha256').update(SOURCE).digest('hex');
    const post: EnginePostJob = {
      jobId: 'job_0123456789',
      kind: 'cutout',
      input: { name: `${sha}.png`, sha256: sha, source: 'E:\\sealed', bytes: SOURCE },
      source: { width: 48, height: 32 },
      target: { width: 48, height: 32 },
      session: true,
    };
    fake?.keepPictureForNextPrompt(PICTURE);

    const result = await comfy.postProcess(post, new AbortController().signal, () => undefined);

    expect(result.picture === undefined ? undefined : Buffer.from(result.picture)).toEqual(PICTURE);
    expect(fake?.stashed().get(`${sha}.png`)).toEqual(SOURCE);
    const prompt = fake?.requests.find((request) => request.path === '/prompt')?.body as {
      prompt: Record<string, { class_type: string }>;
    };
    expect(Object.values(prompt.prompt).map((node) => node.class_type)).toEqual([
      'OnartLoadMemory',
      'OnartCutout',
      'OnartSaveMemory',
    ]);
    expect(buildPostProcessJob(post, true).session).toBe(true);
    expect(diskOf(engineDir)).not.toContain(`${sha}.png`);
  });
});
