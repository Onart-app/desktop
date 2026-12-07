import { afterEach, describe, expect, it } from 'vitest';

import { makeSystemStatsProbe } from '../engine/system-stats-probe.ts';
import { comfyCall } from './comfy-http.ts';
import { makeComfyEngine } from './comfy-engine.ts';
import {
  ENGINE_SECRET_HEADER,
  engineAuthHeaders,
  holdEngineSecret,
  newEngineSecret,
  releaseEngineSecret,
} from './engine-secret.ts';
import { loadFixture, prepareEngine, standIn } from './testing/engine-harness.ts';
import { startFakeComfy } from './testing/fake-comfy-server.ts';

import type { EngineJob } from '@onart/contracts';
import type { ComfyEngine } from './comfy-engine.ts';
import type { PreparedEngine } from './testing/engine-harness.ts';
import type { FakeComfy } from './testing/fake-comfy-server.ts';

const SECRET = newEngineSecret();

let fake: FakeComfy | undefined;
let engine: ComfyEngine | undefined;
let prepared: PreparedEngine | undefined;
afterEach(async () => {
  if (fake !== undefined) {
    releaseEngineSecret(fake.port, SECRET);
  }
  await engine?.close();
  await fake?.close();
  await prepared?.clean();
  engine = undefined;
  fake = undefined;
  prepared = undefined;
});

/** A fake ComfyUI that demands `SECRET`, and an engine client over it. */
const engineBehindADoor = async (): Promise<{
  fake: FakeComfy;
  engine: ComfyEngine;
  job: EngineJob;
}> => {
  const recorded = await loadFixture('load-save');
  fake = await startFakeComfy(recorded, { secret: SECRET });
  prepared = await prepareEngine(recorded);
  engine = makeComfyEngine({ supervisor: standIn(fake.port), engineDir: prepared.engineDir });
  return { fake, engine, job: prepared.job };
};

describe('the engine client and the engine secret', () => {
  it('runs a job on an engine that demands its secret: the calls and the socket all carry it', async () => {
    const { fake: door, engine: client, job } = await engineBehindADoor();
    holdEngineSecret(door.port, SECRET);

    const result = await client.run(job, new AbortController().signal, () => undefined);

    expect(result.outputs.length).toBeGreaterThan(0);
    expect(door.connections()).toBe(1);
    // the fake records a request only once it let it pass: the submit and the history read both did
    const paths = door.requests.map((request) => request.path);
    expect(paths[0]).toBe('/prompt');
    expect(paths.some((path) => path.startsWith('/history/'))).toBe(true);
  });

  it('reaches nothing without it: an answer of 401, and no socket for a job', async () => {
    const { fake: door, engine: client, job } = await engineBehindADoor();

    const answer = await comfyCall(door.port, 'GET', '/system_stats');
    const run = client.run(job, new AbortController().signal, () => undefined);

    expect(answer.status).toBe(401);
    await expect(run).rejects.toMatchObject({ code: 'ENGINE_UNAVAILABLE' });
    expect(door.connections()).toBe(0);
    expect(door.requests).toEqual([]);
  });

  it('is ready only for a probe that carries the secret', async () => {
    const { fake: door } = await engineBehindADoor();
    const probe = makeSystemStatsProbe();

    expect(await probe.ready(door.port)).toBe(false);
    holdEngineSecret(door.port, SECRET);
    expect(await probe.ready(door.port)).toBe(true);
  });

  it('is never ready while the engine answers without its secret: the pack that holds the door did not load', async () => {
    fake = await startFakeComfy(await loadFixture('load-save'));
    holdEngineSecret(fake.port, SECRET);

    expect(await makeSystemStatsProbe().ready(fake.port)).toBe(false);
  });
});

describe('the secrets held by port', () => {
  it('lets an ended engine release its own secret only, not the one of a newer start on the port', () => {
    const port = 9399;
    const older = newEngineSecret();
    const newer = newEngineSecret();
    holdEngineSecret(port, older);
    holdEngineSecret(port, newer);

    releaseEngineSecret(port, older);
    expect(engineAuthHeaders(port)).toEqual({ [ENGINE_SECRET_HEADER]: newer });
    releaseEngineSecret(port, newer);
    expect(engineAuthHeaders(port)).toEqual({});
  });
});
