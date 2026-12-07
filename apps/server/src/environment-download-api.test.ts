/**
 * What `environment.status` says each engine's download weighs: from the pins the app ships, on a studio started on port 0 with its own
 * data dir and a sandbox engine home (the fake machine of infra's tests; nothing is installed).
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeSandbox } from '@onart/infra/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { startEnvironmentStudio } from './testing/environment-studio.ts';

import type { StudioApp } from './create-app.ts';
import type { Sandbox } from '@onart/infra/testing';

let dataDir: string;
let box: Sandbox;
const apps: StudioApp[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-download-'));
  box = makeSandbox();
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  await box.cleanup();
});

const pinsFile = (): string => join(box.resources, 'engine-pins.json');

/** The shipped pins with llama.cpp's zips and the measured downloads of `packages` added; answers the sizes of the sources. */
const pinAs = (packages: Record<string, number>): number => {
  const pins = JSON.parse(readFileSync(pinsFile(), 'utf8')) as {
    comfyui: { size: number };
    packs: { size: number }[];
  };
  const asset = (name: string, size: number) => ({
    name,
    url: `https://example.test/${name}`,
    sha256: 'a'.repeat(64),
    size,
  });
  writeFileSync(
    pinsFile(),
    JSON.stringify({
      ...pins,
      llama: { build: 1, assets: [asset('one.zip', 1000), asset('two.zip', 500)] },
      download: { python: 100, packages },
    }),
  );
  return pins.comfyui.size + pins.packs.reduce((sum, pack) => sum + pack.size, 0);
};

describe('environment: what a download weighs', () => {
  it('adds the sizes the pins hold to the status: the sources, Python and the packages of the PC’s build for ComfyUI, the zips for llama.cpp', async () => {
    const sources = pinAs({ cu130: 10_000, cpu: 10_000, cu126: 10_000 });
    const { client } = await startEnvironmentStudio({ dataDir, box, apps }, {});
    expect((await client.environment.status()).download).toEqual({
      comfy: sources + 100 + 10_000,
      llama: 1500,
    });
  });

  it('names no size for a build the pins did not measure, never a guess', async () => {
    pinAs({});
    const { client } = await startEnvironmentStudio({ dataDir, box, apps }, {});
    expect((await client.environment.status()).download).toEqual({ llama: 1500 });
  });
});
