import { waitFor } from '@onart/contracts/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { makeComfyEngine } from './comfy-engine.ts';
import { MAX_PREVIEW_FRAME_BYTES } from './comfy-previews.ts';
import { makeComfyHub } from './comfy-socket.ts';
import { loadFixture, prepareEngine, standIn } from './testing/engine-harness.ts';
import { previewFrame, startFakeComfy } from './testing/fake-comfy-server.ts';

import type { PreviewMethod } from './preview-args.ts';
import type { PreparedEngine } from './testing/engine-harness.ts';
import type { FakeComfy, FakeComfyOptions } from './testing/fake-comfy-server.ts';
import type { EnginePreview } from '@onart/core';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

let fake: FakeComfy | undefined;
let prepared: PreparedEngine | undefined;
const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
  await fake?.close();
  await prepared?.clean();
  fake = undefined;
  prepared = undefined;
});

/** A fake ComfyUI replaying `load-save` with `options`, and an engine over it. */
const setup = async (options: FakeComfyOptions = {}, previewMethod?: () => PreviewMethod) => {
  const recorded = await loadFixture('load-save');
  fake = await startFakeComfy(recorded, options);
  prepared = await prepareEngine(recorded);
  const engine = makeComfyEngine({
    supervisor: standIn(fake.port),
    engineDir: prepared.engineDir,
    clientId: 'studio-client',
    ...(previewMethod === undefined ? {} : { previewMethod }),
  });
  closers.push(() => engine.close());
  return { engine, job: prepared.job, fake };
};

describe('live previews', () => {
  it('opens every socket with the feature handshake, before anything else', async () => {
    const { engine, job, fake: comfy } = await setup();

    await engine.run(job, new AbortController().signal, () => undefined);

    expect(comfy.clientMessages()[0]).toBe(
      JSON.stringify({ type: 'feature_flags', data: { supports_preview_metadata: true } }),
    );
  });

  it('gives onPreview only the previews of its own prompt and drops the rest', async () => {
    const { engine, job } = await setup({
      binaryDuringRun: (promptId) => [
        previewFrame('another-prompt', Buffer.from([0xff, 0xd8, 0xff, 1])), // somebody else's
        previewFrame(promptId, JPEG, 1), // type 1: no prompt to route by
        previewFrame(promptId, Buffer.concat([JPEG, Buffer.alloc(MAX_PREVIEW_FRAME_BYTES)])), // too big
        previewFrame(promptId, Buffer.from('not an image')),
        Buffer.from([0, 0, 0, 4, 0, 0]), // malformed
        previewFrame(promptId, JPEG), // the one
      ],
    });
    const heard: EnginePreview[] = [];

    await engine.run(
      job,
      new AbortController().signal,
      () => undefined,
      (preview) => heard.push(preview),
    );

    expect(heard.map((one) => [one.mime, [...one.bytes]])).toEqual([['image/jpeg', [...JPEG]]]);
  });

  it('names the preview method in each prompt it posts, read again for every job', async () => {
    let method: PreviewMethod = 'latent2rgb';
    const { engine, job, fake: comfy } = await setup({}, () => method);
    const listen = (): void => undefined;

    await engine.run(job, new AbortController().signal, () => undefined, listen);
    method = 'taesd';
    await engine.run(job, new AbortController().signal, () => undefined, listen);

    const posted = comfy.requests.filter((request) => request.path === '/prompt');
    expect(posted.map((request) => (request.body as { extra_data?: unknown }).extra_data)).toEqual([
      { preview_method: 'latent2rgb' },
      { preview_method: 'taesd' },
    ]);
  });

  it('leaves the method out of a prompt nobody watches', async () => {
    const { engine, job, fake: comfy } = await setup({}, () => 'taesd');

    await engine.run(job, new AbortController().signal, () => undefined);

    const body = comfy.requests.find((request) => request.path === '/prompt')?.body;
    expect(body).not.toHaveProperty('extra_data');
  });

  it('leaves the method to the engine when none is chosen', async () => {
    const { engine, job, fake: comfy } = await setup();

    await engine.run(
      job,
      new AbortController().signal,
      () => undefined,
      () => undefined,
    );

    const body = comfy.requests.find((request) => request.path === '/prompt')?.body;
    expect(body).not.toHaveProperty('extra_data');
  });

  it('runs a job that does not listen for previews as before', async () => {
    const { engine, job } = await setup({
      binaryDuringRun: (promptId) => [previewFrame(promptId, JPEG)],
    });

    const result = await engine.run(job, new AbortController().signal, () => undefined);

    expect(result.outputs).toHaveLength(1);
  });

  it('routes each frame to the prompt it names, whichever prompts are listening', async () => {
    const { fake: comfy } = await setup({
      binaryDuringRun: () => [
        previewFrame('prompt-b', Buffer.from([0xff, 0xd8, 0xff, 2])),
        previewFrame('prompt-a', Buffer.from([0xff, 0xd8, 0xff, 1])),
        previewFrame('prompt-unknown', Buffer.from([0xff, 0xd8, 0xff, 3])),
        previewFrame('prompt-b', Buffer.from([0xff, 0xd8, 0xff, 4])),
      ],
    });
    const hub = makeComfyHub({ clientId: 'hub-client' });
    closers.push(() => hub.close());
    const heard: Record<string, number[]> = { 'prompt-a': [], 'prompt-b': [] };
    for (const id of ['prompt-a', 'prompt-b']) {
      hub.subscribe(id, {
        onMessage: () => undefined,
        onPreview: (preview) => heard[id]?.push(preview.bytes[3] ?? 0),
        onDrop: () => undefined,
      });
    }
    await hub.open(comfy.port);

    await fetch(`http://127.0.0.1:${String(comfy.port)}/prompt`, {
      method: 'POST',
      body: JSON.stringify({ prompt: {}, prompt_id: 'prompt-a', client_id: 'hub-client' }),
    });
    await waitFor(() => heard['prompt-b']?.length === 2, 'both previews of prompt-b');

    expect(heard).toEqual({ 'prompt-a': [1], 'prompt-b': [2, 4] });
  });
});
