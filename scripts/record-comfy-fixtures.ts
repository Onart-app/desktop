/**
 * Re-records the ComfyUI fixtures the driver tests replay. A hand-run recorder, never part of
 * the gate: it starts the installed engine with `--cpu` (no GPU), so run it only by hand:

 *   node scripts/record-comfy-fixtures.ts

 * The engine is `engines/comfy` unless `ONART_ENGINE_HOME` names another home (an engine built aside, to record a new
 * ComfyUI before it is the studio's).

 * Graphs: LoadImage → SaveImage (twice: the second is all cached), Remacri upscale (progress)
 * and the same on a wider image interrupted after its first progress message, and a graph
 * with a missing model (the 400 answer). Nothing loads Qwen; binary preview frames are dropped.
 * After recording it runs a LoadImage → Remacri → SaveImage job end to end through `makeComfyEngine`.
 * Exit codes: 0 done, 1 failed.
 */
import './node-guard.ts';

import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { format, resolveConfig } from 'prettier';

import { makeComfyEngine } from '../packages/infra/src/comfy/comfy-engine.ts';
import { engineAuthHeaders } from '../packages/infra/src/comfy/engine-secret.ts';
import { makeComfySupervisor } from '../packages/infra/src/engine/comfy-supervisor.ts';
import { readEngineInstall } from '../packages/infra/src/engine/engine-install.ts';
import { encodePng } from '../packages/infra/src/stub/png.ts';

import type { ComfyFixture } from '../packages/infra/src/comfy/testing/fake-comfy-server.ts';

const HOME = process.env.ONART_ENGINE_HOME ?? resolve(import.meta.dirname, '../engines/comfy');
const FIXTURES = resolve(import.meta.dirname, '../packages/infra/src/comfy/fixtures');

/** A gradient RGBA PNG, so the upscaler has something to chew on. */
const png = (width: number, height: number): Buffer => {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      rgba.set([(x * 255) / width, (y * 255) / height, 128, 255], (y * width + x) * 4);
    }
  }
  return encodePng(width, height, rgba);
};

type Graph = Record<string, { class_type: string; inputs: Record<string, unknown> }>;

const saveGraph = (image: string): Graph => ({
  '1': { class_type: 'LoadImage', inputs: { image } },
  '2': { class_type: 'SaveImage', inputs: { images: ['1', 0], filename_prefix: 'onart-rec' } },
});
const upscaleGraph = (image: string, model = '4x_foolhardy_Remacri.pth'): Graph => ({
  '1': { class_type: 'LoadImage', inputs: { image } },
  '2': { class_type: 'UpscaleModelLoader', inputs: { model_name: model } },
  '3': {
    class_type: 'ImageUpscaleWithModel',
    inputs: { upscale_model: ['2', 0], image: ['1', 0] },
  },
  '4': { class_type: 'SaveImage', inputs: { images: ['3', 0], filename_prefix: 'onart-rec' } },
});

const isEnd = (
  message: { type: string; data: Record<string, unknown> },
  promptId: string,
): boolean =>
  message.data.prompt_id === promptId &&
  (message.type === 'execution_error' ||
    (message.type === 'executing' && message.data.node === null));

/** One scenario: socket first, then the POST, then every text message until the end. */
const record = async (
  base: string,
  scenario: string,
  graph: Graph,
  interrupt = false,
): Promise<ComfyFixture> => {
  const promptId = randomUUID();
  const clientId = randomUUID().replaceAll('-', '');
  const auth = engineAuthHeaders(Number(new URL(base).port)); // the engine answers only requests with its secret
  const socket = new WebSocket(`${base.replace('http', 'ws')}/ws?clientId=${clientId}`, {
    headers: auth,
  });
  const connect: ComfyFixture['connect'] = [];
  const run: ComfyFixture['run'] = [];
  let posted = false;
  let interruptAfter: number | null = null;
  const ended = new Promise<void>((done) => {
    socket.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') {
        return;
      }
      const message = JSON.parse(event.data) as ComfyFixture['run'][number];
      (posted ? run : connect).push(message);
      if (interrupt && interruptAfter === null && message.type === 'progress') {
        interruptAfter = run.length - 1;
        void fetch(`${base}/interrupt`, {
          method: 'POST',
          headers: auth,
          body: JSON.stringify({ prompt_id: promptId }),
        });
      }
      if (isEnd(message, promptId)) {
        done();
      }
    });
  });
  await new Promise((done) => {
    socket.addEventListener('open', done, { once: true });
  });
  await new Promise((done) => setTimeout(done, 300)); // the initial status message
  posted = true;
  const response = await fetch(`${base}/prompt`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ prompt: graph, prompt_id: promptId, client_id: clientId }),
  });
  const prompt = { status: response.status, body: await response.json() };
  if (response.ok) {
    await ended;
  }
  socket.close();
  const history = await (await fetch(`${base}/history/${promptId}`, { headers: auth })).json();
  return { scenario, promptId, clientId, graph, prompt, connect, run, interruptAfter, history };
};

/** Starts the installed engine on `--cpu` at a port of its own (never the studio's engine port 9241). */
const startEngine = async (dataDir: string) =>
  makeComfySupervisor({
    install: await readEngineInstall(HOME),
    dataDir,
    firstPort: 9341,
    extraArgs: ['--cpu'],
    onState: () => undefined,
    timings: { readyTimeoutMs: 180_000 },
  });

/** Records every scenario into the fixtures folder. */
const recordAll = async (): Promise<void> => {
  const dataDir = join(await mkdtemp(join(tmpdir(), 'comfy-rec-')), 'data');
  const supervisor = await startEngine(dataDir);
  const { port } = await supervisor.ensureRunning();
  const base = `http://127.0.0.1:${String(port)}`;
  try {
    const input = join(dataDir, 'engine', 'input');
    await mkdir(input, { recursive: true });
    await writeFile(join(input, 'rec-small.png'), png(48, 32));
    await writeFile(join(input, 'rec-wide.png'), png(600, 64));
    await writeFile(join(input, 'rec-long.png'), png(1400, 160));
    const scenarios = [
      await record(base, 'load-save', saveGraph('rec-small.png')),
      await record(base, 'cached', saveGraph('rec-small.png')),
      await record(base, 'upscale', upscaleGraph('rec-wide.png')),
      await record(base, 'interrupt', upscaleGraph('rec-long.png'), true),
      await record(base, 'invalid', upscaleGraph('rec-small.png', 'missing-model.pth')),
    ];
    await mkdir(FIXTURES, { recursive: true });
    for (const fixture of scenarios) {
      // the committed file is what the repo's prettier makes of it, so a re-record leaves no format diff
      const file = join(FIXTURES, `${fixture.scenario}.json`);
      const options = { ...(await resolveConfig(file)), filepath: file };
      await writeFile(file, await format(JSON.stringify(fixture), options));
    }
    assert.deepEqual(
      scenarios.map((fixture) => fixture.prompt.status),
      [200, 200, 200, 200, 400],
    );
  } finally {
    await supervisor.stop();
  }
};

/** Runs a LoadImage → Remacri → SaveImage job end to end through `makeComfyEngine`. */
const runEndToEnd = async (): Promise<void> => {
  const root = await mkdtemp(join(tmpdir(), 'comfy-e2e-'));
  const dataDir = join(root, 'data');
  const supervisor = await startEngine(dataDir);
  const engine = makeComfyEngine({ supervisor, engineDir: join(dataDir, 'engine') });
  const image = png(96, 64);
  const sha256 = createHash('sha256').update(image).digest('hex');
  const source = join(root, 'ref.png');
  await writeFile(source, image);
  const phases: string[] = [];
  try {
    const result = await engine.run(
      {
        jobId: 'job_0123456789',
        engine: 'comfy',
        payload: upscaleGraph(`${sha256}.png`),
        inputs: [{ name: `${sha256}.png`, sha256, source }],
      },
      new AbortController().signal,
      (progress) => phases.push(`${progress.phase}:${progress.nodeType ?? ''}`),
    );
    assert.equal(result.outputs.length, 1);
    assert.match(result.outputs[0]?.path ?? '', /onart-rec_\d+_\.png$/);
    assert.ok(phases.includes('loading:UpscaleModelLoader'));
    await engine.free();
  } finally {
    await engine.stop();
  }
};

if (!existsSync(join(HOME, 'install.json'))) {
  process.stderr.write(`The engine is not installed (install.json is missing in ${HOME}).\n`);
  process.exit(1);
}
try {
  await recordAll();
  await runEndToEnd();
  process.stdout.write('Recorded the fixtures and ran the end-to-end job.\n');
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  process.exitCode = 1;
}
