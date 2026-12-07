/**
 * `frames.areas` on a studio started on port 0 with a fake ComfyUI engine: a development studio asks the graph of a detail job for
 * the pictures its area passes draw, keeps them under the frame's folder of its own data folder and lists them; an installed
 * studio builds the graph as it always did, keeps nothing and refuses the door.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CLIENT_HEADER, SubmitResultSchema, TERMINAL_JOB_STATES } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { makeAdapterRegistry, makeEngineRegistry } from '@onart/core';
import { encodePng } from '@onart/infra/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { makeFakeComfyEngine } from './testing/fake-comfy-engine.ts';
import { noGpu } from './testing/no-gpu.ts';
import { qwenImage21Adapter } from './testing/qwen-adapter.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

import type { FakeComfyEngine } from './testing/fake-comfy-engine.ts';
import type { StudioApp } from './create-app.ts';
import type { EngineSetupFactory } from './engines.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { Client } from './testing/studio-world.ts';
import type { GenerationRequest } from '@onart/contracts';

const MODEL = 'qwen-image-2.1';
const RED = [255, 0, 0, 255] as const;
const GREEN = [0, 255, 0, 255] as const;
const BLACK = [0, 0, 0, 255] as const;

let dataDir: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  mkdirSync(tmpdir(), { recursive: true });
  dataDir = mkdtempSync(join(tmpdir(), 'server-area-pictures-'));
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

/** A studio of `layout` over the fake engine, and the request of a text-to-image frame it draws first. */
const start = async (layout: RuntimeLayout) => {
  let comfy: FakeComfyEngine | undefined;
  const engines: EngineSetupFactory = (context) => {
    comfy = makeFakeComfyEngine(join(context.dataDir, 'engine'));
    return Promise.resolve({
      registry: makeEngineRegistry([
        { engine: comfy, version: 'fake comfy', lock: 'lock.test', usesGpu: false },
      ]),
      status: () => ({ kind: 'comfy', state: 'stopped', model: null }),
    });
  };
  const app = createApp(await loadConfig({ dataDir, port: 0 }), {
    engines,
    gpu: noGpu,
    layout,
    adapters: makeAdapterRegistry([qwenImage21Adapter]),
    missingFiles: () => Promise.resolve([]),
  });
  apps.push(app);
  const studio = await app.start();
  const client = clientFor(studio.url, { [CLIENT_HEADER]: 'test' });
  const [project] = await client.projects.list();
  if (project === undefined || comfy === undefined) {
    throw new Error('no sandbox or engine');
  }
  const thread = await client.threads.ensure({ projectId: project.id, slug: 'areas' });
  const request = (extra: Partial<GenerationRequest>): GenerationRequest => ({
    projectId: project.id,
    threadId: thread.id,
    model: MODEL,
    mode: 't2i',
    profile: 'sketch',
    prompt: 'a yellow coin',
    seeds: [301],
    force: true,
    ...extra,
  });
  return { client, comfy, project, request };
};

/** Waits until every job of the turn has ended and answers its first frame. */
const finished = async (client: Client, turnId: `trn_${string}`) => {
  await waitFor(async () => {
    const jobs = await client.jobs.list({ turnId });
    return jobs.length > 0 && jobs.every((job) => TERMINAL_JOB_STATES.includes(job.state));
  }, 'every job of the turn to end');
  const { items } = await client.frames.list({ turnId });
  return items[0];
};

/**
 * Draws a frame, then redraws a red rectangle of it as an edit area and a green one as a detail area, so both passes keep their
 * pictures; answers the area job's frame.
 */
const detailJob = async (h: Awaited<ReturnType<typeof start>>) => {
  const first = SubmitResultSchema.parse(await h.client.generate.submit(h.request({})));
  const base = await finished(h.client, first.turnId);
  if (base === undefined) {
    throw new Error('the first job made no frame');
  }
  const pixels = new Uint8Array(base.width * base.height * 4);
  for (let at = 0; at < base.width * base.height; at += 1) {
    const [x, y] = [at % base.width, Math.floor(at / base.width)];
    const inside =
      x >= base.width / 4 && x < base.width / 2 && y >= base.height / 4 && y < base.height / 2;
    const edit =
      x >= base.width / 2 &&
      x < (base.width * 3) / 4 &&
      y >= base.height / 2 &&
      y < (base.height * 3) / 4;
    pixels.set(inside ? GREEN : edit ? RED : BLACK, at * 4);
  }
  const mask = await h.client.assets.upload({
    projectId: h.project.id,
    file: new File([new Uint8Array(encodePng(base.width, base.height, pixels))], 'mask.png', {
      type: 'image/png',
    }),
  });
  const second = SubmitResultSchema.parse(
    await h.client.generate.submit(
      h.request({ mode: 'inpaint', init: base.id, mask: mask.id, detail: {}, prompt: '' }),
    ),
  );
  const frame = await finished(h.client, second.turnId);
  if (frame === undefined) {
    const jobs = await h.client.jobs.list({ turnId: second.turnId });
    throw new Error(
      `the area job made no frame: ${JSON.stringify(jobs.map((job) => job.error ?? job.state))}`,
    );
  }
  return frame;
};

/** The preview nodes of the graph the engine ran last. */
const previewsOf = (comfy: FakeComfyEngine): string[] => {
  const graph = comfy.graphs.at(-1) ?? {};
  return Object.keys(graph).filter((id) => graph[id]?.class_type === 'PreviewImage');
};

describe('the pictures of the area passes', () => {
  it('a development studio keeps one picture per preview node under the frame and lists them in order', async () => {
    const h = await start(runtimeLayout());
    const frame = await detailJob(h);

    const areas = await h.client.frames.areas({ frameId: frame.id });
    const nodes = previewsOf(h.comfy);
    expect(nodes.length).toBeGreaterThan(0);
    expect(areas.frameId).toBe(frame.id);
    expect(areas.pictures.map(({ pass, area, role }) => [pass, area, role])).toEqual([
      ['edit', undefined, 'redraw'],
      ['detail', 1, 'crop'],
      ['detail', 1, 'redraw'],
    ]);
    expect(areas.pictures).toHaveLength(nodes.length);
    for (const picture of areas.pictures) {
      expect(picture.path.win.startsWith(join(dataDir, 'debug', 'areas', frame.id))).toBe(true);
      expect(existsSync(picture.path.win)).toBe(true);
    }
    expect(areas.pictures[1]?.box).toMatchObject({
      bounds: { width: expect.any(Number) as number },
    });
  });

  it('an installed studio builds the graph as always, keeps no picture and refuses the door', async () => {
    // an installed studio lists itself in its engines' folder: the test's own, never the repo's
    const h = await start({
      ...runtimeLayout(),
      mode: 'packaged',
      enginesDir: () => join(dataDir, 'engines'),
    });
    const frame = await detailJob(h);

    expect(previewsOf(h.comfy)).toEqual([]);
    expect(existsSync(join(dataDir, 'debug'))).toBe(false);
    const refused = await refusalOf(h.client.frames.areas({ frameId: frame.id }));
    expect(refused.code).toBe('CONFLICT');
    expect(refused.data).toMatchObject({ reason: 'dev-only' });
  });
});
