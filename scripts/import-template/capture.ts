/**
 * `capture`: starts the sandbox engine on the CPU once, reads `/object_info`, writes the fixture
 * `adapters/comfy-template/src/fixtures/object-info.json` and stops the engine by its PID (the sandbox folder goes with it).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { reduceObjectInfo } from '../../packages/infra/src/engine/install/object-info.ts';
import { startSandbox } from '../../packages/infra/src/engine/install/node-sandbox.ts';
import { writeJson } from './write.ts';

import type { SandboxOptions } from '../../packages/infra/src/engine/install/node-sandbox.ts';

/** Where the fixture lives, under the repo root. */
export const fixturePath = (repoDir: string): string =>
  join(repoDir, 'adapters', 'comfy-template', 'src', 'fixtures', 'object-info.json');

/** Where the whole node list lives (minified, named by the engine's version); the catalog reads it at a refresh. */
export const fullFixturePath = (repoDir: string, comfyui: string): string =>
  join(repoDir, 'adapters', 'comfy-template', 'node-lists', `object-info-v${comfyui}.json`);

/** Runs the capture: returns the number of classes and specs written. */
export async function capture(
  options: SandboxOptions & { readonly repoDir: string; readonly out: (line: string) => void },
): Promise<{ classes: number; specs: number; comfyui: string }> {
  const sandbox = await startSandbox(options);
  try {
    const info = (await sandbox.get('/object_info')) as Parameters<typeof reduceObjectInfo>[1];
    const fixture = reduceObjectInfo(sandbox.comfyui, info);
    await writeJson(fixturePath(options.repoDir), fixture);
    const full = fullFixturePath(options.repoDir, fixture.comfyui);
    await mkdir(join(full, '..'), { recursive: true });
    await writeFile(full, JSON.stringify(reduceObjectInfo(sandbox.comfyui, info, { all: true })));
    options.out(
      `captured ${String(fixture.classes.length)} classes, ${String(Object.keys(fixture.specs).length)} specs, ${String(fixture.apiNodes.length)} API nodes (ComfyUI ${fixture.comfyui})`,
    );
    return {
      classes: fixture.classes.length,
      specs: Object.keys(fixture.specs).length,
      comfyui: fixture.comfyui,
    };
  } finally {
    options.out(
      `stopping the sandbox engine (launcher ${String(sandbox.pids.launcher)}, interpreter ${String(sandbox.pids.engine)})`,
    );
    await sandbox.stop();
  }
}
