/**
 * `loras.delete` and `loras.undoDelete` on a studio over a fake Hugging Face: a downloaded LoRA moves into
 * the holding folder and comes back byte for byte, and once the window has passed the file
 * goes for good with what grew from it. Temp roots only; the user's model folders are never touched.
 */
import { copyFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { CLIENT_HEADER, CONFIRMED_HEADER, CONFIRMED_VALUE } from '@onart/contracts';
import { makeFakeRecycler } from '@onart/core/testing';
import { describe, expect, it } from 'vitest';

import {
  baseDir,
  filledList,
  INK,
  INK_NAME,
  QWEN,
  startHub,
  stateNames,
  useHubWorld,
} from './testing/hub-world.ts';
import { waitFor } from '@onart/contracts/testing';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

import type { DeletionOverrides } from './model-deletion.ts';
import type { Harness } from './testing/hub-world.ts';

useHubWorld();

const INK_FILE = (h: Harness): string =>
  join(h.root, 'loras', 'hf', 'acme', 'qwen-ink', 'qwen-ink.safetensors');
const VALUES = { steps: 20, cfg: 4, cfgWithNegative: 4, loras: [{ name: INK_NAME, strength: 1 }] };

/** A studio with the INK LoRA downloaded and verified, the user's trigger words set on it and a profile that names it. */
const withInk = async (deletion?: DeletionOverrides): Promise<Harness> => {
  const h = await startHub(deletion === undefined ? {} : { deletion });
  await filledList(h);
  await h.client.loras.download({ model: QWEN, ...INK });
  await waitFor(() => stateNames(h.downloads(), INK.repo).includes('downloaded'), 'the download');
  await h.client.loras.setTriggerWords({ name: INK_NAME, triggerWords: ['mine'] });
  await h.client.profiles.save({ model: QWEN, name: 'Ink portrait', values: VALUES });
  return h;
};

describe('a LoRA he placed by hand', () => {
  it('goes to the Recycle Bin on his act, and is FORBIDDEN to an agent', async () => {
    const recycler = makeFakeRecycler();
    const h = await withInk({ windowMs: 5, recycler });
    const mine = join(h.root, 'loras', 'mine.safetensors');
    copyFileSync(INK_FILE(h), mine);
    const agent = clientFor(h.studio.url, {
      [CLIENT_HEADER]: 'cli',
      [CONFIRMED_HEADER]: CONFIRMED_VALUE,
    });

    expect((await refusalOf(agent.loras.delete({ name: 'mine.safetensors' }))).code).toBe(
      'FORBIDDEN',
    );
    expect(existsSync(mine)).toBe(true);

    const done = await h.client.loras.delete({ name: 'mine.safetensors' });

    expect(done.removed.map((file) => file.name)).toEqual(['mine.safetensors']);
    await waitFor(() => recycler.recycled.length === 1, 'the bin');
    expect(existsSync(INK_FILE(h))).toBe(true); // the downloaded one stands
  });
});

describe('loras.delete', () => {
  it('holds a downloaded LoRA, names the profiles that use it, and undo brings the same bytes back', async () => {
    const h = await withInk();
    const file = INK_FILE(h);
    const bytes = readFileSync(file);
    const mtime = statSync(file).mtimeMs;

    const done = await h.client.loras.delete({ name: INK_NAME });

    expect(done).toMatchObject({
      removed: [{ name: INK_NAME, bytes: bytes.length }],
      kept: [],
      profiles: ['Ink portrait'],
      freedBytes: bytes.length,
      broken: [],
    });
    expect(existsSync(file)).toBe(false);
    expect(existsSync(join(h.root, '.onart-deleted', `${done.holdId}.json`))).toBe(true);
    expect(await h.client.loras.list({ model: QWEN })).toEqual([]);
    expect(h.events('loras.hub').length).toBeGreaterThan(0);

    const back = await h.client.loras.undoDelete({ holdId: done.holdId });

    expect(back.restored).toEqual([{ name: INK_NAME, bytes: bytes.length }]);
    expect(readFileSync(file).equals(bytes)).toBe(true);
    expect(statSync(file).mtimeMs).toBe(mtime);
    expect(existsSync(join(h.root, '.onart-deleted'))).toBe(false);
    const [entry] = await h.client.loras.list({ model: QWEN });
    expect(entry).toMatchObject({
      name: INK_NAME,
      triggerWords: ['mine'],
      origin: { repo: INK.repo },
    });
    const gone = await refusalOf(h.client.loras.undoDelete({ holdId: done.holdId }));
    expect(gone.code).toBe('NOT_FOUND');
  });

  it('after the window deletes the file for good with its hash, words and origin; a new download starts clean', async () => {
    const h = await withInk({ windowMs: 5 });
    const cache = join(baseDir(), 'data', 'cache', 'loras.json');
    expect(readFileSync(cache, 'utf8')).toContain('qwen-ink');

    const done = await h.client.loras.delete({ name: INK_NAME });
    await waitFor(
      () =>
        !existsSync(join(h.root, '.onart-deleted')) &&
        !readFileSync(cache, 'utf8').includes('qwen-ink'),
      'the purge',
    );

    await expect(h.client.loras.undoDelete({ holdId: done.holdId })).rejects.toBeDefined();
    const row = (await h.client.loras.hubList({ model: QWEN })).items.find(
      (i) => i.repo === INK.repo,
    );
    expect(row?.installed).toBe(false);
    // the user's words went with the file: the next download shows the card's
    await h.client.loras.download({ model: QWEN, ...INK });
    await waitFor(
      () => stateNames(h.downloads(), INK.repo).filter((s) => s === 'downloaded').length === 2,
      'the second download',
    );
    expect((await h.client.loras.list({ model: QWEN }))[0]?.triggerWords).toEqual(['inkwash']);
  });
});
