import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { HubListSchema } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { makeSampleImage } from '@onart/infra/testing';
import { describe, expect, it } from 'vitest';

import { baseDir, hubGet, QWEN, startHub, stateNames, useHubWorld } from './testing/hub-world.ts';
import { safetensorsBytes } from './testing/safetensors.ts';
import { stubHeader } from './testing/lora-headers.ts';

import type { FakeCivitaiModel } from './testing/fake-civitai.ts';

// Civitai's LoRAs in the «LoRA» catalog over a fake Civitai: the list through the real API, the pinned download with the stored key, the
// pictures from Civitai's image host. What the hub decides with these rows is core's (lora-hub/application/*.test.ts); the client's wire
// (the key as a bearer, the 429 wait) is infra's (hub/civitai-client.test.ts).
useHubWorld();

const STUB = 'stub';
const KEY = 'civ_test_key_0123456789';
const FILE = 'ink_xl.safetensors';
const INK = { repo: 'civitai/101', path: `1010/${FILE}` } as const;

/** The fake's models: two of SDXL (one with a picture and trigger words) and one of Flux, which the stub's family does not list. */
const models = async (): Promise<FakeCivitaiModel[]> => [
  {
    id: 101,
    name: 'Ink XL',
    base: 'SDXL 1.0',
    downloads: 900,
    trainedWords: ['inkwash', 'sumi'],
    files: [{ name: FILE, bytes: safetensorsBytes(stubHeader(), 'ink') }],
    pictures: [
      { bytes: await makeSampleImage({ format: 'png', width: 640, height: 512, seed: 3 }) },
    ],
  },
  { id: 102, name: 'Plain XL', base: 'SDXL 1.0', downloads: 10 },
  { id: 103, name: 'Flux Thing', base: 'Flux.1 D', downloads: 5000 },
];

/** A studio whose stub model's family has the Civitai base `SDXL 1.0`, over a fake Civitai that takes `KEY`. */
const startCivitai = async () =>
  startHub({ civitai: { models: await models(), key: KEY, bases: ['SDXL 1.0'] } });

describe('loras.hubList with Civitai', () => {
  it('lists the fake models of the family’s base names, most downloaded first, with their pictures through the studio’s route, none locked while no key is stored; a family with no Civitai name lists none and asks nothing', async () => {
    const h = await startCivitai();

    const list = HubListSchema.parse(await h.client.loras.hubList({ model: STUB, limit: 100 }));
    const rows = list.items.filter((item) => item.provider === 'civitai');

    expect(rows.map((row) => row.repo)).toEqual(['civitai/101', 'civitai/102']);
    expect(rows[0]).toMatchObject({ name: 'Ink XL', downloads: 900, base: 'SDXL 1.0' });
    expect(rows.map((row) => [row.needsKey, row.keyLocked])).toEqual([
      ['civitai', undefined],
      ['civitai', undefined],
    ]);
    expect(list.sources).toContain('civitai');
    // the typed narrowing finds a Civitai row by its name, which its repo id `civitai/<number>` does not carry
    const narrowed = HubListSchema.parse(
      await h.client.loras.hubList({ model: STUB, limit: 100, narrow: 'ink xl' }),
    );
    expect(narrowed.items.map((item) => item.repo)).toEqual(['civitai/101']);

    // the picture is Civitai's own, served by the one picture route as a WebP; a key nobody registered is no proxy
    const host = `127.0.0.1:${String(h.studio.port)}`;
    const detail = await h.client.loras.hubDetail({ model: STUB, repo: INK.repo });
    expect(detail.triggerWords).toEqual(['inkwash', 'sumi']);
    const picture = await hubGet(
      h.studio.port,
      host,
      `${detail.images[0]?.thumb ?? '/none'}?w=256`,
    );
    expect([picture.status, picture.type]).toEqual([200, 'image/webp']);
    const stray = await hubGet(h.studio.port, host, `/hub/images/${'0'.repeat(32)}`);
    expect(stray.status).toBe(404);

    const none = HubListSchema.parse(await h.client.loras.hubList({ model: QWEN }));
    expect(none.items.some((item) => item.provider === 'civitai')).toBe(false);
    // the list is asked of Civitai once: the narrowed list above is served from the cached one
    expect(h.civitai?.seen.filter((line) => line.startsWith('GET /api/v1/models?'))).toHaveLength(
      1,
    );
  });
});

describe('loras.download from Civitai', () => {
  it('tries the file with no key stored, and when Civitai refuses locks that model alone until a key is stored', async () => {
    const h = await startCivitai();
    await h.client.loras.hubList({ model: STUB, limit: 100 });

    await h.client.loras.download({ model: STUB, ...INK });
    await waitFor(() => stateNames(h.downloads(), INK.repo).includes('failed'), 'the refusal');

    const failed = h.downloads().find((event) => event.state === 'failed');
    expect(failed?.error?.reason).toBe('gated');
    // the request carried no key
    expect(h.civitai?.authed).not.toContain('GET /api/download/models/1010');
    const locked = HubListSchema.parse(await h.client.loras.hubList({ model: STUB, limit: 100 }));
    expect(
      locked.items
        .filter((item) => item.provider === 'civitai')
        .map((item) => [item.repo, item.needsKey, item.keyLocked]),
    ).toEqual([
      ['civitai/101', 'civitai', true],
      ['civitai/102', 'civitai', undefined],
    ]);
    expect((await h.client.loras.hubDetail({ model: STUB, repo: INK.repo })).keyLocked).toBe(true);
    await expect(h.client.loras.download({ model: STUB, ...INK })).rejects.toMatchObject({
      data: { reason: 'gated', source: 'civitai' },
    });

    await h.client.settings.set({ sourceKeys: { civitai: KEY } });
    const unlocked = HubListSchema.parse(await h.client.loras.hubList({ model: STUB, limit: 100 }));
    expect(unlocked.items.map((item) => item.needsKey)).not.toContain('civitai');
  });

  it('fetches the pinned file with the stored key to civitai.com’s first request only, verifies its SHA256 and lands it in the LoRA folder', async () => {
    const h = await startCivitai();
    await h.client.settings.set({ sourceKeys: { civitai: KEY } });
    const unlocked = HubListSchema.parse(await h.client.loras.hubList({ model: STUB, limit: 100 }));
    expect(unlocked.items.find((item) => item.repo === INK.repo)?.needsKey).toBeUndefined();

    await h.client.loras.download({ model: STUB, ...INK });
    await waitFor(() => stateNames(h.downloads(), INK.repo).includes('downloaded'), 'the download');

    const folder = join(h.root, 'loras', 'civitai', '101', '1010');
    // the file lands under the version's file name, not the download address's version id
    expect(readdirSync(folder)).toEqual([FILE]);
    const bytes = readFileSync(join(folder, FILE));
    expect(createHash('sha256').update(bytes).digest('hex').toUpperCase()).toBe(
      h.civitai?.sha256Of(101, FILE),
    );
    // the key went to the download's own address, and to no other request of that kind: not to the CDN it redirected to
    expect(h.civitai?.authed).toContain('GET /api/download/models/1010');
    expect(h.civitai?.authed.filter((line) => line.includes('/cdn/'))).toEqual([]);
    expect(JSON.stringify(h.downloads())).not.toContain(KEY);
  });

  it('ends as denied with no file left when Civitai refuses the key, and the list stays served', async () => {
    const h = await startCivitai();
    await h.client.settings.set({ sourceKeys: { civitai: 'civ_wrong_key_9876543210' } });

    const list = HubListSchema.parse(await h.client.loras.hubList({ model: STUB, limit: 100 }));
    expect(list.items.filter((item) => item.provider === 'civitai')).toHaveLength(2);
    await h.client.loras.download({ model: STUB, ...INK });
    await waitFor(() => stateNames(h.downloads(), INK.repo).includes('failed'), 'the refusal');

    const failed = h.downloads().find((event) => event.state === 'failed');
    expect(failed?.error?.reason).toBe('denied');
    expect(JSON.stringify(h.downloads())).not.toContain('civ_wrong_key');
    const loras = join(h.root, 'loras', 'civitai');
    expect(existsSync(loras) ? readdirSync(loras, { recursive: true }) : []).toEqual(
      expect.not.arrayContaining([FILE, `${FILE}.part`]),
    );
    expect(existsSync(join(baseDir(), 'data', 'cache', 'hub'))).toBe(true);
  });
});
