import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { lockSha256 } from '@onart/infra';
import { writeFakeEngineHome, writeFixtureResources } from '@onart/infra/testing';

import { worldEngineHome } from './environment-presets.ts';

/** The ports a world's caller may pin: the studio's and the engine's; none pinned means the studio picks a free one. */
interface WorldPorts {
  readonly port?: number | undefined;
  readonly enginePort?: number | undefined;
}

/** The world's own tracked engine files: its pins, lock and file lists are the fixtures' that the fake archives answer, never the repo's. */
export const worldEngineResources = (dataDir: string): string => join(dataDir, 'engine-resources');

/** Leaves the engine home as a finished install does, so the environment reads as installed (the engine itself is the fake one). */
export const writeInstall = async (dataDir: string): Promise<string> => {
  const home = worldEngineHome(dataDir);
  const resources = worldEngineResources(dataDir);
  writeFixtureResources(resources);
  await writeFakeEngineHome(home, await lockSha256(join(resources, 'requirements.lock')));
  return home;
};

/** The `config.json` a broker seeded, else `{}`. */
const readSeed = (file: string): Record<string, unknown> => {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
};

/**
 * Writes `config.json`: whatever the caller seeded (ports, say) stays, and the world sets the engine home (the fake
 * install) and an LLM address on a closed port, so the user's llama-server is never called by a click in the SPA.
 */
export const writeConfig = (dataDir: string, engineHome: string, options: WorldPorts): void => {
  const file = join(dataDir, 'config.json');
  const seed = readSeed(file);
  const ports = (seed.ports ?? {}) as Record<string, unknown>;
  const port = options.port ?? 0;
  writeFileSync(
    file,
    JSON.stringify({
      ...seed,
      ports: {
        ...ports,
        ...(port > 0 ? { server: port } : {}),
        ...(options.enginePort === undefined ? {} : { engine: options.enginePort }),
      },
      paths: { ...(seed.paths as object | undefined), engine: engineHome },
      // the memory scene's card is small: a frame needs 2 GB of working room there, not the 4 GB of the user's own PC
      queue: { minFreeVramMb: 2048, ...(seed.queue as object | undefined) },
      llm: {
        source: 'external',
        ...(seed.llm as object | undefined),
        baseUrl: 'http://127.0.0.1:9/v1',
      },
    }),
  );
};
