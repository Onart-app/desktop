import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { HubListSchema } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { clientWith } from './testing/agent-world.ts';
import {
  baseDir,
  filledList,
  INK,
  QWEN,
  startHub,
  stateNames,
  useHubWorld,
} from './testing/hub-world.ts';
import { qwenHeader } from './testing/lora-headers.ts';
import { refusalOf } from './testing/refusal.ts';
import { safetensorsBytes } from './testing/safetensors.ts';

// A key is an option, never a duty: a gated Hugging Face repo is listed with no token and its download is locked; with the token
// stored in the settings it downloads, verified; a token the repo's terms refuse says so; the token never leaves the server.
useHubWorld();

const TOKEN = 'hf_test_token_0123456789';
const GATED = { repo: 'acme/gated', path: 'gated.safetensors' } as const;

/** The `sourceKeys` section of a `config.json`'s text. */
const storedKeys = (file: string): unknown =>
  (JSON.parse(file) as { sourceKeys?: unknown }).sourceKeys;

/** The gated repo's row of the model's list. */
const gatedRow = async (h: Awaited<ReturnType<typeof startHub>>) =>
  HubListSchema.parse(await h.client.loras.hubList({ model: QWEN })).items.find(
    (item) => item.repo === GATED.repo,
  );

describe('gated Hugging Face repos with and without a token', () => {
  it('lists the repo locked and refuses its download with no token, then downloads it, verified, once the token is stored; forgetting it locks it again', async () => {
    const h = await startHub({ hfToken: TOKEN });
    await filledList(h);

    expect((await gatedRow(h))?.needsKey).toBe('huggingface');
    expect((await h.client.loras.hubDetail({ model: QWEN, repo: GATED.repo })).needsKey).toBe(
      'huggingface',
    );
    const refused = await refusalOf(h.client.loras.download({ model: QWEN, ...GATED }));
    expect(refused).toMatchObject({ code: 'CONFLICT', data: { reason: 'gated' } });
    expect(h.hf.authed).toEqual([]);

    const stored = await h.client.settings.set({ sourceKeys: { huggingface: TOKEN } });
    expect(stored.sourceKeys).toEqual({ huggingfaceSet: true, civitaiSet: false });
    await waitFor(async () => (await gatedRow(h))?.needsKey === undefined, 'the row unlocking');

    await h.client.loras.download({ model: QWEN, ...GATED });
    await waitFor(
      () => stateNames(h.downloads(), GATED.repo).includes('downloaded'),
      'the download',
    );
    const file = join(h.root, 'loras', 'hf', 'acme', 'gated', 'gated.safetensors');
    expect(existsSync(file)).toBe(true);
    expect(existsSync(`${file}.part`)).toBe(false);
    expect(h.hf.authed.some((line) => line.includes('/acme/gated/resolve/'))).toBe(true);

    await h.client.settings.set({ sourceKeys: { huggingface: '' } });
    await waitFor(async () => (await gatedRow(h))?.needsKey === 'huggingface', 'the row locking');
  });

  it('says `denied`, with the source’s own words, and keeps the file unfetched when the token is sent and the repo’s terms still refuse the account', async () => {
    const h = await startHub({ hfToken: TOKEN });
    const words = 'Access to model acme/closed is restricted: accept its licence on the site';
    h.hf.add([
      {
        id: 'acme/closed',
        gated: 'manual',
        denies: words,
        tags: ['lora'],
        files: { 'closed.safetensors': safetensorsBytes(qwenHeader(), 'closed-weights') },
      },
    ]);
    await h.client.settings.set({ sourceKeys: { huggingface: TOKEN } });

    const refused = await refusalOf(
      h.client.loras.download({ model: QWEN, repo: 'acme/closed', path: 'closed.safetensors' }),
    );

    expect(refused).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'denied', message: words },
    });
    expect(existsSync(join(h.root, 'loras', 'hf', 'acme', 'closed'))).toBe(false);
  });
});

describe('a token Hugging Face does not take', () => {
  it('is not stored: the host’s whoami refuses it, the write says `refused`, and config.json keeps no key', async () => {
    const h = await startHub({ hfToken: TOKEN });

    const refused = await refusalOf(
      h.client.settings.set({ sourceKeys: { huggingface: 'hf_wrong_token_9876543210' } }),
    );

    expect(refused).toMatchObject({
      code: 'INVALID_INPUT',
      data: { key: 'sourceKeys.huggingface', reason: 'refused' },
    });
    expect(JSON.stringify(refused)).not.toContain('hf_wrong_token');
    expect((await h.client.settings.get()).sourceKeys).toEqual({
      huggingfaceSet: false,
      civitaiSet: false,
    });
    const file = join(baseDir(), 'data', 'config.json');
    expect(existsSync(file) ? storedKeys(readFileSync(file, 'utf8')) : undefined).toBeUndefined();
  });

  it('is checked outside the write queue: another settings write answers while the host’s whoami is still held', async () => {
    const h = await startHub({ hfToken: TOKEN });
    let release = (): void => undefined;
    h.hf.whoamiHeld = new Promise((resolve) => {
      release = resolve;
    });

    const storing = h.client.settings.set({ sourceKeys: { huggingface: TOKEN } });
    await waitFor(() => h.hf.seen.includes('GET /api/whoami-v2'), 'the check asked');
    const other = await h.client.settings.set({ history: { depth: 30 } });

    expect(other.sourceKeys?.huggingfaceSet).toBe(false);
    release();
    expect((await storing).sourceKeys?.huggingfaceSet).toBe(true);
  });

  it('once stored and then revoked, is dropped for one more try: a public list and file are served, a gated repo stays `denied`', async () => {
    const h = await startHub({ hfToken: TOKEN });
    await h.client.settings.set({ sourceKeys: { huggingface: TOKEN } });
    h.hf.token = 'hf_rotated_token_0000000000';

    const list = await filledList(h);
    expect(list.items.some((item) => item.repo === INK.repo)).toBe(true);
    await h.client.loras.download({ model: QWEN, ...INK });
    await waitFor(() => stateNames(h.downloads(), INK.repo).includes('downloaded'), 'the download');
    expect(existsSync(join(h.root, 'loras', 'hf', 'acme', 'qwen-ink', INK.path))).toBe(true);

    const gated = await refusalOf(h.client.loras.download({ model: QWEN, ...GATED }));
    expect(gated).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'denied', message: 'Invalid credentials in Authorization header' },
    });
  });
});

describe('the keys are the user’s secret', () => {
  it('never come back from settings.get, are in config.json only, and an agent cannot set them', async () => {
    const h = await startHub();
    await h.client.settings.set({ sourceKeys: { civitai: TOKEN } });

    const read = JSON.stringify(await h.client.settings.get());
    expect(read).not.toContain(TOKEN);
    expect(JSON.parse(read)).toMatchObject({ sourceKeys: { civitaiSet: true } });
    const file = readFileSync(join(baseDir(), 'data', 'config.json'), 'utf8');
    expect(storedKeys(file)).toEqual({ civitai: TOKEN });

    const agent = clientWith(h.studio.url);
    const refused = await refusalOf(
      agent.settings.set({ sourceKeys: { huggingface: 'x'.repeat(8) } }),
    );
    expect(refused.code).toBe('FORBIDDEN');
    expect(JSON.stringify(await agent.settings.get())).not.toContain(TOKEN);
    expect(storedKeys(readFileSync(join(baseDir(), 'data', 'config.json'), 'utf8'))).toEqual({
      civitai: TOKEN,
    });
  });
});
