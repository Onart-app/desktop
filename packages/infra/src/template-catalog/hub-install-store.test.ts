import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { makeHubInstallStore } from './hub-install-store.ts';

import type { HubInstall } from '@onart/contracts';

const record = (sha: string): HubInstall => ({
  repo: 'acme/finetune',
  revision: 'd'.repeat(40),
  path: 'x.safetensors',
  bytes: 7,
  sha256: sha.repeat(64),
  folder: 'checkpoints',
  read: { kind: 'tensors', rev: 2 },
  at: 1,
});

const ID = 'hf-acme-finetune-0a1b2c3d';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const scratch = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), 'hub-installs-'));
  dirs.push(dir);
  return dir;
};

describe('the records of installed Hugging Face checkpoints', () => {
  it('keeps the old record and leaves no staged file when a write fails midway', async () => {
    const dir = await scratch();
    await makeHubInstallStore({ dir }).put(ID, record('a'));
    const failing = makeHubInstallStore({
      dir,
      calls: { rename: () => Promise.reject(new Error('disk gone')) },
    });

    await expect(failing.put(ID, record('b'))).rejects.toMatchObject({ code: 'INTERNAL' });

    expect(await makeHubInstallStore({ dir }).read()).toEqual([record('a')]);
    expect(await readdir(dir)).toEqual([`${ID}.json`]);
  });

  it('holds none when the first write fails, skips a damaged file and ends a record', async () => {
    const dir = await scratch();
    const failing = makeHubInstallStore({
      dir,
      calls: { rename: () => Promise.reject(new Error('disk gone')) },
    });
    await expect(failing.put(ID, record('a'))).rejects.toMatchObject({ code: 'INTERNAL' });
    expect(await failing.read()).toEqual([]);

    const store = makeHubInstallStore({ dir });
    await store.put(ID, record('a'));
    await writeFile(join(dir, 'hf-broken-0a1b2c3d.json'), '{ not json');
    expect(await store.read()).toEqual([record('a')]);

    await store.remove(ID);
    await store.remove(ID);
    expect(await store.read()).toEqual([]);
  });
});
