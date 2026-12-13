/**
 * The first start after an update builds the engine the new version pins as the act's last step: `update.status` reads `engine`
 * while the build goes on and `updated` once it is in use (the studio of `testing/environment-studio.ts`).
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { makeUpdateRecord } from '@onart/infra';
import { makeSandbox } from '@onart/infra/testing';
import { waitFor } from '@onart/contracts/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runtimeLayout } from './runtime-layout.ts';
import { startEnvironmentStudio, stateOf } from './testing/environment-studio.ts';

import type { StudioApp } from './create-app.ts';
import type { Sandbox } from '@onart/infra/testing';

let dataDir: string;
let box: Sandbox;
const apps: StudioApp[] = [];

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-update-engine-'));
  box = makeSandbox();
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  await box.cleanup();
});

describe('the update act brings the engine along', () => {
  it('shows the engine build as the act’s step after the restart, then reads updated', async () => {
    const first = await startEnvironmentStudio({ dataDir, box, apps });
    await first.client.environment.install();
    await waitFor(async () => (await stateOf(first.client)) === 'installed', 'the first install');
    // the engine the old version left is behind the pin the new version ships
    const file = join(box.home, 'install.json');
    const record = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    writeFileSync(
      file,
      JSON.stringify({ ...record, comfyui: { tag: 'v0.40.0', commit: 'a'.repeat(40) } }),
    );
    await first.app.stop();
    // the update's record: the studio that starts now is the first of the version it installed
    const { version } = runtimeLayout();
    await makeUpdateRecord(dataDir).handed({
      from: '0.0.1',
      to: version,
      installer: 'Onart-Setup.exe',
      previous: null,
    });

    const { client, studio } = await startEnvironmentStudio(
      { dataDir, box, apps },
      { followEnginePin: true },
    );
    await waitFor(async () => (await stateOf(client)) === 'installed', 'the engine to follow');
    await waitFor(
      async () => (await client.update.status()).act.state === 'updated',
      'the act to read updated',
    );

    const acts = studio.events
      .readAfter(0)
      .flatMap((event) => (event.type === 'update.status' ? [event.data.act.state] : []));
    expect(acts).toContain('engine');
    expect(acts.at(-1)).toBe('updated');
    expect((await client.update.status()).act).toEqual({
      state: 'updated',
      from: '0.0.1',
      to: version,
    });
  });
});
