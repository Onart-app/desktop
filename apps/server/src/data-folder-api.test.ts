/**
 * `settings.dataFolderCheck` through a real studio on port 0 with its own data dir: a
 * loopback caller gets the verdict as an answer (a refusal is not an error), the studio's own data
 * folder is `same`, and nothing is created by asking. The refusal from another device is held by
 * `phone-guard-api.test.ts` (this procedure is on its PC-only list).
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CLIENT_HEADER, DataFolderVerdictSchema } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { noGpu } from './testing/no-gpu.ts';
import { clientFor } from './testing/studio-world.ts';

import type { StudioApp } from './create-app.ts';
import type { ApiContract } from '@onart/contracts';
import type { ContractRouterClient } from '@orpc/contract';

let base: string;
let dataDir: string;
const apps: StudioApp[] = [];

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'server-data-folder-'));
  dataDir = join(base, 'data');
  mkdirSync(dataDir);
});
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.stop()));
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

const start = async (): Promise<ContractRouterClient<ApiContract>> => {
  const app = createApp(await loadConfig({ dataDir, port: 0 }), { gpu: noGpu });
  apps.push(app);
  const studio = await app.start();
  return clientFor(studio.url, { [CLIENT_HEADER]: 'test' });
};

describe('settings.dataFolderCheck', () => {
  it('answers a missing folder as a start from scratch and creates nothing, and refuses the folder in force and a foreign one as answers, not errors', async () => {
    const client = await start();
    const target = join(base, 'fresh', 'Onart');
    const verdict = DataFolderVerdictSchema.parse(
      await client.settings.dataFolderCheck({ path: ` ${target} ` }),
    );
    expect(verdict).toEqual({ ok: true, path: target, kind: 'empty' });
    expect(existsSync(join(base, 'fresh'))).toBe(false);
    // a refusal is an answer, not an error
    expect(await client.settings.dataFolderCheck({ path: dataDir })).toMatchObject({
      ok: false,
      kind: 'refused',
      reason: 'same',
    });
    const photos = join(base, 'photos');
    mkdirSync(photos);
    writeFileSync(join(photos, 'a.jpg'), 'x');
    expect(await client.settings.dataFolderCheck({ path: photos })).toMatchObject({
      ok: false,
      reason: 'foreign',
    });
    expect(await client.settings.dataFolderCheck({ path: 'relative\\folder' })).toMatchObject({
      ok: false,
      reason: 'not-local',
    });
  });
});
