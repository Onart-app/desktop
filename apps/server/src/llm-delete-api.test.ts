/**
 * `llm.delete` and `llm.undoDelete` over a fake Hugging Face and the user's hand-placed Qwen: a downloaded
 * GGUF leaves with its projector and comes back byte for byte, the assistant's quant goes too with its choice moved to what stays (the
 * boundary tables are core's) and back with the undo, and after the window the file goes with what grew from it.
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

import { GEMMA_REPO, QWEN_REPO } from './testing/fake-hf-gguf.ts';
import { clientFor } from './testing/studio-world.ts';
import { loadLlm, waitHelperSettled } from './testing/llm-load.ts';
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

/** The assistant's file as the settings hold it now. */
const activeOf = async (h: LlmHarness): Promise<string | undefined> =>
  (await h.client.settings.get()).llm.local?.active;

describe('llm.delete', () => {
  it('takes the assistant’s last quant with its projector, leaving the assistant with none, and undo brings both back with the choice', async () => {
    const h = await withGemma();
    const quant = join(h.root, 'llm', ...ID.split('/'));
    const bytes = readFileSync(quant);
    await h.client.settings.set({ llm: { local: { active: ID } } });

    const done = await h.client.llm.delete({ id: ID });

    expect(done.removed.map((file) => file.name).sort()).toEqual([PROJECTOR, ID].sort());
    expect(done.kept).toEqual([]);
    expect(existsSync(quant)).toBe(false);
    expect(await installedIds(h)).toEqual([QWEN_ID]);
    expect(await activeOf(h)).toBeUndefined();
    expect(
      h.events('llm.hub').some((e) => e.type === 'llm.hub' && e.data.what === 'installed'),
    ).toBe(true);

    await h.client.llm.undoDelete({ holdId: done.holdId });

    expect(readFileSync(quant).equals(bytes)).toBe(true);
    expect(await installedIds(h)).toEqual([ID, QWEN_ID].sort());
    expect(await activeOf(h)).toBe(ID);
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

const Q4 = `hf/${QWEN_REPO}/Qwen3.5-4B-Q4_K_M.gguf`;
const Q6 = `hf/${QWEN_REPO}/Qwen3.5-4B-Q6_K.gguf`;

/** A studio with two quants of Qwen downloaded and Gemma's Q4_K_M beside them, the assistant on Qwen's Q6_K. */
const withQuants = async (): Promise<LlmHarness> => {
  const h = await startLlm({ qwen: false, config: { source: 'studio' } });
  await waitFor(
    async () => (await h.client.llm.hubList({})).items.some((item) => item.repo === QWEN_REPO),
    'the list',
  );
  for (const [repo, path] of [
    [QWEN_REPO, 'Qwen3.5-4B-Q4_K_M.gguf'],
    [QWEN_REPO, 'Qwen3.5-4B-Q6_K.gguf'],
    [GEMMA_REPO, QUANT],
  ] as const) {
    await h.client.llm.download({ repo, path });
  }
  await waitFor(async () => (await installedIds(h)).length === 3, 'the three quants');
  await h.client.settings.set({ llm: { local: { active: Q6 } } });
  return h;
};

describe('llm.delete of a model’s chosen quant', () => {
  it('moves the assistant to the nearest smaller quant, the undo puts it back, and a pick names only a quant of its own model', async () => {
    const h = await withQuants();
    expect(
      (await refusalOf(h.client.settings.set({ llm: { local: { quants: { [QWEN_REPO]: ID } } } })))
        .data,
    ).toMatchObject({ key: 'llm.local.quants', reason: 'not-installed' });

    const done = await h.client.llm.delete({ id: Q6 });

    expect(await activeOf(h)).toBe(Q4);
    await h.client.llm.undoDelete({ holdId: done.holdId });
    expect(await installedIds(h)).toContain(Q6);
    expect(await activeOf(h)).toBe(Q6);
  });

  it('brings only the file back when he chose again since the delete', async () => {
    const h = await withQuants();
    const done = await h.client.llm.delete({ id: Q6 });
    await h.client.settings.set({ llm: { local: { active: ID } } });

    await h.client.llm.undoDelete({ holdId: done.holdId });

    expect(await installedIds(h)).toContain(Q6);
    expect(await activeOf(h)).toBe(ID);
  });

  it('two deletes of its two quants at once leave the assistant on no file that is gone, and their undos put it back', async () => {
    const h = await withQuants();

    const [six, four] = await Promise.all([
      h.client.llm.delete({ id: Q6 }),
      h.client.llm.delete({ id: Q4 }),
    ]);

    expect(await installedIds(h)).toEqual([ID]);
    expect(await activeOf(h)).toBeUndefined();
    await h.client.llm.undoDelete({ holdId: four.holdId });
    await h.client.llm.undoDelete({ holdId: six.holdId });
    expect(await activeOf(h)).toBe(Q6);
  });
});

describe('llm.delete while the assistant is in a call', () => {
  it('refuses the file its call runs on as busy and holds nothing, and takes it once the call has ended', async () => {
    const h = await withGemma();
    await h.client.settings.set({ llm: { local: { active: ID } } });
    await loadLlm(h);
    const quant = join(h.root, 'llm', ...ID.split('/'));
    h.host.holdChats(true);
    const call = h.client.prompt.correct({ positive: 'a fox' });
    await waitFor(() => h.host.waitingChats() === 1, 'the call to reach the helper');

    expect((await refusalOf(h.client.llm.delete({ id: ID }))).data).toMatchObject({
      reason: 'busy',
    });
    expect(existsSync(quant)).toBe(true);
    expect(await activeOf(h)).toBe(ID);

    h.host.releaseChats();
    await call;
    await waitHelperSettled(h.client);
    await h.client.llm.delete({ id: ID });

    expect(existsSync(quant)).toBe(false);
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
    expect(placed.data).toMatchObject({ reason: 'recycle-off' }); // his file goes only to a Recycle Bin, and this studio has none
    expect(existsSync(join(h.root, 'llm', 'mmproj-F16.gguf'))).toBe(true);
    expect((await refusalOf(h.client.llm.deleteFile({ id: QWEN_ID, force: true }))).code).toBe(
      'NOT_FOUND',
    );
  });
});
