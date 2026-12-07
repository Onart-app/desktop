/**
 * `llm.delete` and `llm.undoDelete` over a fake Hugging Face and the user's hand-placed Qwen: a downloaded
 * GGUF leaves with its projector and comes back byte for byte, the helper's active model is refused (the boundary tables are core's),
 * and after the window the file goes with what grew from it.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  CLIENT_HEADER,
  CONFIRMED_HEADER,
  CONFIRMED_VALUE,
  LlmDownloadEventSchema,
} from '@onart/contracts';
import { makeFakeRecycler } from '@onart/core/testing';
import { describe, expect, it } from 'vitest';

import { GEMMA_REPO } from './testing/fake-hf-gguf.ts';
import { clientFor } from './testing/studio-world.ts';
import { QWEN_ID, startLlm, useLlmWorld } from './testing/llm-world.ts';
import { waitFor } from '@onart/contracts/testing';
import { refusalOf } from './testing/refusal.ts';

import type { LlmHarness } from './testing/llm-world.ts';
import type { Recycler } from '@onart/core';

useLlmWorld();

const QUANT = 'gemma-4-E4B-it-Q4_K_M.gguf';
const ID = `hf/${GEMMA_REPO}/${QUANT}`;
const PROJECTOR = `hf/${GEMMA_REPO}/mmproj-F16.gguf`;

const landed = (h: LlmHarness, path: string): boolean =>
  h
    .events('llm.download')
    .map((event) => LlmDownloadEventSchema.parse(event.data))
    .some((event) => event.path === path && event.state === 'downloaded');

/** A studio with Gemma's Q4_K_M and its projector downloaded beside the user's Qwen. */
const withGemma = async (windowMs?: number, recycler?: Recycler): Promise<LlmHarness> => {
  const h = await startLlm({
    deletion: {
      ...(windowMs === undefined ? {} : { windowMs }),
      ...(recycler === undefined ? {} : { recycler }),
    },
  });
  let ready = false;
  await waitFor(async () => {
    ready = (await h.client.llm.hubList({})).items.some((item) => item.repo === GEMMA_REPO);
    return ready;
  }, 'the list');
  await h.client.llm.download({ repo: GEMMA_REPO, path: QUANT });
  await waitFor(() => landed(h, QUANT) && landed(h, 'mmproj-F16.gguf'), 'both files');
  return h;
};

const installedIds = async (h: LlmHarness): Promise<string[]> =>
  (await h.client.llm.installed()).models.map((model) => model.id).sort();

describe('llm.delete', () => {
  it('refuses the helper’s active model, then takes a quant with its projector and undo brings both back byte for byte', async () => {
    const h = await withGemma();
    const quant = join(h.root, 'llm', ...ID.split('/'));
    const bytes = readFileSync(quant);
    await h.client.settings.set({ llm: { local: { active: ID } } });
    expect((await refusalOf(h.client.llm.delete({ id: ID }))).data).toMatchObject({
      reason: 'active-llm',
    });
    expect(existsSync(quant)).toBe(true);
    await h.client.settings.set({ llm: { local: { active: QWEN_ID } } });

    const done = await h.client.llm.delete({ id: ID });

    expect(done.removed.map((file) => file.name).sort()).toEqual([PROJECTOR, ID].sort());
    expect(done.kept).toEqual([]);
    expect(existsSync(quant)).toBe(false);
    expect(await installedIds(h)).toEqual([QWEN_ID]);
    expect(
      h.events('llm.hub').some((e) => e.type === 'llm.hub' && e.data.what === 'installed'),
    ).toBe(true);

    await h.client.llm.undoDelete({ holdId: done.holdId });

    expect(readFileSync(quant).equals(bytes)).toBe(true);
    expect(await installedIds(h)).toEqual([ID, QWEN_ID].sort());
  });

  it('after the window leaves nothing of the file: the hold, its origin, its hash', async () => {
    const h = await withGemma(5);
    await h.client.settings.set({ llm: { local: { active: QWEN_ID } } });
    const hashes = join(h.dataDir, 'cache', 'llm.json');
    expect(readFileSync(hashes, 'utf8').toLowerCase()).toContain('gemma');

    await h.client.llm.delete({ id: ID });
    await waitFor(
      () =>
        !existsSync(join(h.root, '.onart-deleted')) &&
        !readFileSync(hashes, 'utf8').toLowerCase().includes('gemma'),
      'the purge',
    );

    const detail = await h.client.llm.hubDetail({ repo: GEMMA_REPO });
    expect(detail.installed).toBe(false);
    expect(await installedIds(h)).toEqual([QWEN_ID]);
  });
});

describe('a model he placed by hand', () => {
  it('goes with its projector to the Recycle Bin on his act, and is FORBIDDEN to an agent', async () => {
    const recycler = makeFakeRecycler();
    const h = await withGemma(5, recycler);
    await h.client.settings.set({ llm: { local: { active: ID } } }); // the helper runs on another model
    const agent = clientFor(h.studio.url, {
      [CLIENT_HEADER]: 'cli',
      [CONFIRMED_HEADER]: CONFIRMED_VALUE,
    });

    expect((await refusalOf(agent.llm.delete({ id: QWEN_ID }))).code).toBe('FORBIDDEN');
    expect(existsSync(join(h.root, 'llm', QWEN_ID))).toBe(true);

    const done = await h.client.llm.delete({ id: QWEN_ID });

    expect(done.removed.map((file) => file.name).sort()).toEqual([QWEN_ID, 'mmproj-F16.gguf']);
    await waitFor(() => recycler.recycled.length === 2, 'the bin');
  });
});

describe('llm.deleteFile', () => {
  it('keeps a projector a quant pairs, takes it when forced and undo brings it back; a hand-placed one and a quant are refused', async () => {
    const h = await withGemma();
    await h.client.settings.set({ llm: { local: { active: QWEN_ID } } });
    const projector = join(h.root, 'llm', ...PROJECTOR.split('/'));
    const bytes = readFileSync(projector);

    const kept = await refusalOf(h.client.llm.deleteFile({ id: PROJECTOR }));
    expect(kept.data).toMatchObject({
      reason: 'nothing-to-delete',
      kept: [{ name: PROJECTOR, why: 'shared' }],
    });
    expect(existsSync(projector)).toBe(true);

    const done = await h.client.llm.deleteFile({ id: PROJECTOR, force: true });
    expect(done.removed.map((file) => file.name)).toEqual([PROJECTOR]);
    expect(done.broken).toEqual([QUANT]);
    expect(existsSync(projector)).toBe(false);
    expect(await installedIds(h)).toEqual([ID, QWEN_ID].sort());

    await h.client.llm.undoDelete({ holdId: done.holdId });
    expect(readFileSync(projector).equals(bytes)).toBe(true);

    const placed = await refusalOf(h.client.llm.deleteFile({ id: 'mmproj-F16.gguf', force: true }));
    expect(placed.data).toMatchObject({ reason: 'active-llm' }); // the helper runs on it
    expect(existsSync(join(h.root, 'llm', 'mmproj-F16.gguf'))).toBe(true);
    expect((await refusalOf(h.client.llm.deleteFile({ id: QWEN_ID, force: true }))).code).toBe(
      'NOT_FOUND',
    );
  });
});
