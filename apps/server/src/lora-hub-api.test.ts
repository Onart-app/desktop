import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { HubListSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  baseDir,
  filledList,
  hubGet,
  INK,
  INK_NAME,
  QWEN,
  startHub,
  stateNames,
  TAILNET,
  useHubWorld,
} from './testing/hub-world.ts';
import { qwenHeader } from './testing/lora-headers.ts';
import { phoneClient } from './testing/phone-client.ts';
import { refusalOf } from './testing/refusal.ts';
import { safetensorsBytes } from './testing/safetensors.ts';
import { waitFor } from '@onart/contracts/testing';
import { webpSize } from './testing/webp-size.ts';

// The LoRA hub over a fake Hugging Face. What the hub decides (the pages, the verdicts, the plan of a download,
// the offline and rate-limit states) is core's: packages/core/src/lora-hub/application/*.test.ts and hub/application/*.test.ts.
// What the phone may not call is phone-guard-api.test.ts; the picture route's keys and widths are http/hub-image.test.ts.
useHubWorld();

/** A repo call to the fake (`GET /api/models/<owner>/<repo>`), not the list. */
const isRepoCall = (line: string): boolean => line.startsWith('GET /api/models/acme/');

describe('loras.download', () => {
  it('downloads a verified file into loras/hf/<owner>/<repo>, and loras.list shows it at once with its origin; asked again it is present and queues nothing', async () => {
    const h = await startHub();
    await filledList(h);

    const queued = await h.client.loras.download({ model: QWEN, ...INK });
    expect(queued.file).toMatchObject({ path: INK.path, state: { state: 'queued' } });
    await waitFor(() => stateNames(h.downloads(), INK.repo).includes('downloaded'), 'the download');

    const events = h.downloads().filter((event) => event.repo === INK.repo);
    expect(events[0]).toMatchObject({ state: 'queued', name: INK_NAME, percent: 0 });
    expect(events.at(-1)).toMatchObject({ state: 'downloaded', percent: 100 });
    const file = join(h.root, 'loras', 'hf', 'acme', 'qwen-ink', 'qwen-ink.safetensors');
    expect(existsSync(file)).toBe(true);
    expect(existsSync(`${file}.part`)).toBe(false);

    // no restart and no wait for a hash: the verified sha256 is already in the catalog
    const [entry, ...rest] = await h.client.loras.list({ model: QWEN });
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({
      name: INK_NAME,
      label: 'qwen-ink',
      compatibility: 'compatible',
      triggerWords: ['inkwash'],
      sha256: h.hf.sha256Of(INK.repo, INK.path),
      origin: { repo: INK.repo, path: INK.path, url: 'https://huggingface.co/acme/qwen-ink' },
    });
    expect(entry?.path.win).toBe(file);
    const row = HubListSchema.parse(await h.client.loras.hubList({ model: QWEN })).items.find(
      (item) => item.repo === INK.repo,
    );
    expect(row?.installed).toBe(true);

    const before = h.downloads().length;
    const again = await h.client.loras.download({ model: QWEN, ...INK });
    expect(again.file.state).toEqual({ state: 'present', name: INK_NAME });
    expect(h.downloads()).toHaveLength(before);
    expect(h.events('models.download')).toEqual([]);
  });

  it('refuses with low-disk before a byte is saved', async () => {
    const h = await startHub({ freeBytes: 10 });
    await filledList(h);

    const refused = await refusalOf(h.client.loras.download({ model: QWEN, ...INK }));

    expect(refused.code).toBe('CONFLICT');
    expect(refused.data).toMatchObject({ reason: 'low-disk', freeBytes: 10 });
    expect(h.downloads()).toEqual([]);
    expect(existsSync(join(h.root, 'loras'))).toBe(false);
  });

  it('cancels one file mid-transfer (the .part stays) and a queued one at once, idempotently', async () => {
    const h = await startHub();
    await filledList(h);
    h.hf.hold.add('acme/big-qwen/big.safetensors');
    const big = { repo: 'acme/big-qwen', path: 'big.safetensors' };
    const edit = { repo: 'acme/qwen-edit', path: 'edit.safetensors' };

    await h.client.loras.download({ model: QWEN, ...big });
    await waitFor(() => stateNames(h.downloads(), big.repo).includes('downloading'), 'progress');
    await h.client.loras.download({ model: QWEN, ...edit });
    const detail = await h.client.loras.hubDetail({ model: QWEN, repo: big.repo });
    expect(detail.files[0]?.state.state).toBe('downloading');
    expect(
      (await h.client.loras.hubDetail({ model: QWEN, repo: edit.repo })).files[0]?.state,
    ).toEqual({
      state: 'queued',
    });

    // the one behind the running file is reported cancelled at once, not when the chain reaches it
    expect(await h.client.loras.cancelDownload(edit)).toEqual({ cancelled: true });
    expect(stateNames(h.downloads(), edit.repo)).toEqual(['queued', 'cancelled']);
    expect(await h.client.loras.cancelDownload(big)).toEqual({ cancelled: true });
    expect(stateNames(h.downloads(), big.repo).at(-1)).toBe('cancelled');

    const folder = join(h.root, 'loras', 'hf', 'acme', 'big-qwen');
    expect(readdirSync(folder)).toEqual(['big.safetensors.part']);
    expect(existsSync(join(h.root, 'loras', 'hf', 'acme', 'qwen-edit'))).toBe(false);
    expect(await h.client.loras.cancelDownload(big)).toEqual({ cancelled: false });
    expect(
      (await h.client.loras.hubDetail({ model: QWEN, repo: big.repo })).files[0]?.state,
    ).toEqual({ state: 'missing' });
  });
});

describe('GET /hub/images/<key>', () => {
  it('serves each frame preview size as a WebP of that long side and the original bare, asks Hugging Face once, keeps the original on disk, never enlarges, and is open to the phone', async () => {
    const h = await startHub();
    await h.client.settings.set({ network: { allowedHosts: [TAILNET] } });
    await filledList(h);
    const detail = await h.client.loras.hubDetail({ model: QWEN, repo: INK.repo });
    const path = detail.images[0]?.thumb ?? '';
    const host = `127.0.0.1:${String(h.studio.port)}`;
    const resolves = () => h.hf.seen.filter((line) => line.includes('/images/fox.png')).length;

    let asked = 0;
    for (const size of [256, 768, 1600]) {
      const made = await hubGet(h.studio.port, host, `${path}?w=${String(size)}`);
      asked ||= resolves();
      expect(made.status).toBe(200);
      expect(made.type).toBe('image/webp');
      expect(made.cache).toBe('public, max-age=31536000, immutable');
      expect(webpSize(made.body)).toEqual({ width: size, height: Math.round((size * 2) / 3) });
    }
    const original = await hubGet(h.studio.port, host, path);
    expect(original.type).toBe('image/png');
    expect(original.body.subarray(1, 4).toString('latin1')).toBe('PNG');
    // one fetch from Hugging Face for every size and the original, and the original kept on disk
    expect(asked).toBeGreaterThan(0);
    expect(resolves()).toBe(asked);
    const kept = join(baseDir(), 'data', 'cache', 'hub', 'images');
    expect(readdirSync(join(kept, 'originals')).map((name) => name.split('.').pop())).toEqual([
      'png',
    ]);

    // a smaller original keeps its size in every preview
    const spicy = await h.client.loras.hubDetail({ model: QWEN, repo: 'acme/spicy' });
    const bird = spicy.images.find((image) => image.original.endsWith('/samples/bird.png'));
    const small = await hubGet(h.studio.port, host, `${bird?.thumb ?? '/none'}?w=768`);
    expect(webpSize(small.body)).toEqual({ width: 48, height: 64 });

    // the phone browses: list, detail and the picture are open to it
    const phone = phoneClient(h.studio.port, TAILNET);
    expect((await phone.loras.hubList({ model: QWEN })).items.length).toBeGreaterThan(0);
    const preview = await hubGet(h.studio.port, TAILNET, `${path}?w=256`);
    expect([preview.status, preview.cache]).toEqual([200, 'public, max-age=31536000, immutable']);
  });
});

describe('offline', () => {
  it('serves the cache with offline when Hugging Face is gone, and a detail with no cache is CONFLICT offline', async () => {
    const h = await startHub({ hub: { ttlMs: 0, retryMs: 1 } });
    h.hf.delayRepoMs = 60_000;
    const first = HubListSchema.parse(await h.client.loras.hubList({ model: QWEN }));
    await h.hf.stop();

    await new Promise((resolve) => setTimeout(resolve, 10));
    const offline = HubListSchema.parse(await h.client.loras.hubList({ model: QWEN }));

    expect(offline.fetch.state).toBe('offline');
    expect(offline.fetch.fetchedAt).toBe(first.fetch.fetchedAt);
    expect(offline.items.map((item) => item.repo)).toEqual(first.items.map((item) => item.repo));
    const failed = await refusalOf(h.client.loras.hubDetail({ model: QWEN, repo: INK.repo }));
    expect(failed.code).toBe('CONFLICT');
    expect(failed.data).toMatchObject({ reason: 'offline' });
  });
});

describe('studio shutdown', () => {
  it('ends inside the launcher grace while the filler is waiting on Hugging Face', async () => {
    const h = await startHub();
    h.hf.delayRepoMs = 60_000;
    await h.client.loras.hubList({ model: QWEN });
    await waitFor(() => h.hf.seen.some((line) => isRepoCall(line)), 'a repo call in flight');

    const started = Date.now();
    await h.app.stop();

    expect(Date.now() - started).toBeLessThan(10_000);
  });

  it('aborts a running LoRA download well inside the budget and keeps the .part', async () => {
    const h = await startHub();
    await filledList(h);
    h.hf.hold.add('acme/big-qwen/big.safetensors');
    await h.client.loras.download({ model: QWEN, repo: 'acme/big-qwen', path: 'big.safetensors' });
    await waitFor(
      () => stateNames(h.downloads(), 'acme/big-qwen').includes('downloading'),
      'progress',
    );

    const started = Date.now();
    await h.app.stop();

    expect(Date.now() - started).toBeLessThan(10_000);
    expect(
      existsSync(join(h.root, 'loras', 'hf', 'acme', 'big-qwen', 'big.safetensors.part')),
    ).toBe(true);
  });
});

describe('loras.hubList over the files on this PC', () => {
  it('keeps the installed rows on request and shows a file the hub does not know as a row of its own', async () => {
    const h = await startHub();
    const filled = await filledList(h);
    const folder = join(h.root, 'loras');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'mine.safetensors'), safetensorsBytes(qwenHeader(), 'own'));

    const all = HubListSchema.parse(await h.client.loras.hubList({ model: QWEN, limit: 100 }));
    expect(all.items).toHaveLength(filled.items.length + 1);
    const installed = HubListSchema.parse(
      await h.client.loras.hubList({ model: QWEN, installed: true }),
    );
    expect(installed.items).toHaveLength(1);
    expect(installed.items[0]).toMatchObject({
      repo: 'local/mine.safetensors',
      installed: true,
      local: { name: 'mine.safetensors', compatibility: 'compatible' },
    });
    const facets = await h.client.loras.hubFacets({ model: QWEN, installed: true });
    expect(facets.find((facet) => facet.field === 'author')?.values).toEqual([
      { value: 'local', count: 1 },
    ]);
  });
});
