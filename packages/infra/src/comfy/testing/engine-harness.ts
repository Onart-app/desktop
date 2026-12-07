import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ComfyFixture } from './fake-comfy-server.ts';
import type { EngineJob } from '@onart/contracts';
import type { EngineSupervisor } from '@onart/core';

/** Loads a recorded exchange from `comfy/fixtures/<name>.json`. */
export const loadFixture = async (name: string): Promise<ComfyFixture> =>
  JSON.parse(
    await readFile(join(import.meta.dirname, '..', 'fixtures', `${name}.json`), 'utf8'),
  ) as ComfyFixture;

/** A supervisor stand-in: the engine "runs" on the fake's port. */
export const standIn = (port: number): EngineSupervisor => ({
  ensureRunning: () => Promise.resolve({ port }),
  stop: () => Promise.resolve(),
  restart: () => Promise.resolve({ port }),
  status: () => ({ kind: 'comfy', state: 'ready' as const, model: null, port }),
});

/** A prepared engine folder and a job over a fixture's graph; `clean` removes the folder. */
export interface PreparedEngine {
  readonly engineDir: string;
  readonly job: EngineJob;
  clean(): Promise<void>;
}

/** An engine dir with the recorded output files in place, and a job over the fixture's graph. */
export const prepareEngine = async (recorded: ComfyFixture): Promise<PreparedEngine> => {
  const root = await mkdtemp(join(tmpdir(), 'comfy-engine-'));
  const engineDir = join(root, 'engine');
  await mkdir(join(engineDir, 'output'), { recursive: true });
  for (const name of JSON.stringify(recorded.history).match(/onart-rec_\d+_\.png/g) ?? []) {
    await writeFile(join(engineDir, 'output', name), 'png');
  }
  const image = (recorded.graph['1'] as { inputs: { image: string } }).inputs.image;
  const data = Buffer.from(`source of ${image}`);
  const source = join(root, 'source.png');
  await writeFile(source, data);
  return {
    engineDir,
    job: {
      jobId: 'job_0123456789',
      engine: 'comfy',
      payload: recorded.graph,
      inputs: [{ name: image, sha256: createHash('sha256').update(data).digest('hex'), source }],
    },
    clean: () => rm(root, { recursive: true, force: true, maxRetries: 5 }),
  };
};
