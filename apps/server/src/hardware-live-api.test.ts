/**
 * The hardware facts follow the engine folder in force: `paths.engine` changes through `settings.set` on a running studio
 * (port 0, its own data dir, two sandbox homes) and the torch build and the folder the disk is read for are the new
 * folder's at once, with no restart.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { HARDWARE_CLASSES, fakeHardwareProbe } from '@onart/core/testing';
import { makeSandbox, writeFakeEngineHome } from '@onart/infra/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { startEnvironmentStudio } from './testing/environment-studio.ts';

import type { StudioApp } from './create-app.ts';
import type { HardwareDoor } from './hardware.ts';
import type { Sandbox } from '@onart/infra/testing';

let dataDir: string;
let oldBox: Sandbox;
let newBox: Sandbox;
const apps: StudioApp[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-hardware-live-'));
  oldBox = makeSandbox();
  newBox = makeSandbox();
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  await oldBox.cleanup();
  await newBox.cleanup();
});

describe('hardware: the engine folder in force', () => {
  it('reads the torch build and the disk of the new folder after paths.engine changes, with no restart', async () => {
    await writeFakeEngineHome(oldBox.home, 'a'.repeat(64), { build: 'cu130', device: null });
    await writeFakeEngineHome(newBox.home, 'b'.repeat(64), { build: 'cpu', device: null });
    const probe = fakeHardwareProbe(HARDWARE_CLASSES.nvidia12);
    let diskHome: (() => string) | undefined;
    const door: HardwareDoor = {
      probe: (engineHome) => {
        diskHome = engineHome;
        return probe;
      },
      refreshWindowMs: 0,
    };
    const { client } = await startEnvironmentStudio(
      { dataDir, box: oldBox, apps },
      { hardware: door },
    );
    expect(diskHome?.()).toBe(oldBox.home);
    expect(await client.system.hardware()).toMatchObject({ build: 'cu130' });

    await client.settings.set({ paths: { engine: newBox.home } });

    expect(diskHome?.()).toBe(newBox.home);
    expect(await client.system.hardware()).toMatchObject({ build: 'cpu' });
  });
});
