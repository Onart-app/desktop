import {
  FacetSchema,
  LlmDownloadEventSchema,
  LlmHubDetailSchema,
  LlmHubListSchema,
} from '@onart/contracts';
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  GATED_QUANT,
  GATED_REPO,
  GEMMA_REPO,
  gatedGgufRepo,
  gemmaQ4Bytes,
  ggufRepos,
  NEWER_REPO,
  OTHER_REPO,
  QWEN_REPO,
  STRANGER_REPO,
} from './testing/fake-hf-gguf.ts';
import { QWEN_ID, startLlm, useLlmWorld } from './testing/llm-world.ts';

import { refusalOf } from './testing/refusal.ts';
import { waitFor } from '@onart/contracts/testing';

import type { LlmHarness } from './testing/llm-world.ts';

useLlmWorld();

const GEMMA_QUANT = 'gemma-4-E4B-it-Q4_K_M.gguf';
const GEMMA_ID = `hf/${GEMMA_REPO}/${GEMMA_QUANT}`;
/** The token the fake Hugging Face takes for its gated repos. */
const TOKEN = 'hf_test_token_0123456789';

/** The catalog once the filler has read the Qwen and Gemma repos (sizes, vision and fit). */
const filledList = async (h: LlmHarness) => {
  let latest = LlmHubListSchema.parse(await h.client.llm.hubList({}));
  await waitFor(async () => {
    latest = LlmHubListSchema.parse(await h.client.llm.hubList({}));
    return [QWEN_REPO, GEMMA_REPO].every(
      (repo) => latest.items.find((item) => item.repo === repo)?.recommended !== undefined,
    );
  }, 'the filler');
  return latest;
};

/** The `llm.download` events of one file so far, as their states. */
const states = (h: LlmHarness, path: string): string[] =>
  h
    .events('llm.download')
    .map((event) => LlmDownloadEventSchema.parse(event.data))
    .filter((event) => event.path === path)
    .map((event) => event.state);

describe('the LLM catalog', () => {
  it('lists the shortlist first, fills sizes, vision and the fit in the background, opens a card and serves its picture', async () => {
    const h = await startLlm();
    const bare = LlmHubListSchema.parse(await h.client.llm.hubList({}));

    // the shortlist first, then every other repo by downloads: a stranger's too, and one the engine cannot run yet; then his own file, until a repo's detail claims it
    expect(bare.items.map((item) => item.repo)).toEqual([
      QWEN_REPO,
      GEMMA_REPO,
      OTHER_REPO,
      STRANGER_REPO,
      NEWER_REPO,
      'local/Qwen3.5-4B-Q6_K.gguf',
    ]);
    expect(bare.items.map((item) => [item.repo, item.trusted, item.needsNewerEngine])).toEqual([
      [QWEN_REPO, true, undefined],
      [GEMMA_REPO, true, undefined],
      [OTHER_REPO, true, undefined],
      [STRANGER_REPO, false, undefined],
      [NEWER_REPO, false, true],
      ['local/Qwen3.5-4B-Q6_K.gguf', false, undefined],
    ]);
    expect(bare.total).toBe(bare.items.length);
    expect(bare.items[0]).toMatchObject({ repo: QWEN_REPO, curated: { order: 0 }, trusted: true });
    expect(bare.gpu).toEqual({ totalMb: 12_288 });
    expect(bare.fetch.state).toBe('fresh');
    const search = LlmHubListSchema.parse(await h.client.llm.hubList({ search: 'abliterated' }));
    expect(search.items.map((item) => [item.repo, item.trusted])).toEqual([[STRANGER_REPO, false]]);

    const filled = await filledList(h);
    // the hand-placed Q6_K is the repo's quant by its sha256 once the detail is read: no row of its own
    expect(filled.items.some((item) => item.local !== undefined)).toBe(false);
    const qwen = filled.items.find((item) => item.repo === QWEN_REPO);
    expect(qwen).toMatchObject({
      architecture: 'qwen35',
      contextMax: 262_144,
      vision: true,
      quantCount: 2,
      fit: 'full',
      // the hand-placed Q6_K is this repo's file by its sha256
      installed: true,
      recommended: { label: 'Q6_K', role: 'model', recommended: true, fit: 'full' },
    });
    expect(
      h.events('llm.hub').some((event) => event.type === 'llm.hub' && event.data.what === 'list'),
    ).toBe(true);

    const card = LlmHubDetailSchema.parse(await h.client.llm.hubDetail({ repo: QWEN_REPO }));
    expect(card.quants.map((quant) => quant.label)).toEqual(['Q6_K', 'Q4_K_M']);
    expect(card.projectors.map((file) => file.path)).toEqual(['mmproj-F16.gguf']);
    expect(card.profile).toBe('qwen35');
    expect(card.readme).toContain('Qwen3.5-4B');
    // the page carries the reading its fits were judged with, the same as the list's
    expect([card.gpu, card.ramMb]).toEqual([bare.gpu, bare.ramMb]);
    expect(bare.ramMb).toBeGreaterThan(0);

    const gemma = LlmHubDetailSchema.parse(await h.client.llm.hubDetail({ repo: GEMMA_REPO }));
    // an agent reads the card as plain text; the page draws the document, which holds the table and nothing a stranger could run
    expect(gemma.readme).toContain('MMLU-Pro · 69.4 · 61.2 · 79.1');
    expect(gemma.readme).not.toMatch(/<|\|/);
    expect(gemma.document.some((block) => block.t === 'table')).toBe(true);
    expect(JSON.stringify(gemma.document)).not.toMatch(
      /<script|iframe|javascript:|onclick|evil.example/,
    );
    const [picture] = gemma.images;
    expect(picture?.thumb).toMatch(/^\/hub\/images\/[0-9a-f]{32}$/);
    // the studio serves the picture it registered, through the index the LoRA hub shares
    const served = await fetch(`${h.studio.url}${picture?.thumb ?? ''}`);
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/png');
    expect(await refusalOf(h.client.llm.hubDetail({ repo: 'nobody/Nothing-GGUF' }))).toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('the LLM catalog filters', () => {
  it('keeps the installed repos on request, filters by a field and counts the fields for the same rows', async () => {
    const h = await startLlm();
    await filledList(h);

    const installed = LlmHubListSchema.parse(await h.client.llm.hubList({ installed: true }));
    expect(installed.items.map((item) => item.repo)).toEqual([QWEN_REPO]);
    const vision = LlmHubListSchema.parse(
      await h.client.llm.hubList({ filters: { vision: 'yes' } }),
    );
    expect(vision.items.map((item) => item.repo)).toContain(QWEN_REPO);
    expect(vision.items.every((item) => item.vision === true)).toBe(true);

    const facets = FacetSchema.array().parse(await h.client.llm.hubFacets({ installed: true }));
    expect(facets.map((facet) => facet.field)).toEqual([
      'memory',
      'maker',
      'family',
      'author',
      'quant',
      'size',
      'context',
      'vision',
      'license',
      'provider',
    ]);
    expect(facets.find((facet) => facet.field === 'author')?.values).toEqual([
      { value: QWEN_REPO.split('/')[0], count: 1 },
    ]);
  });
});

describe('a GGUF download', () => {
  it('lands with its projector, shows installed with its origin, and never activates the model', async () => {
    const h = await startLlm();
    await filledList(h);

    const queued = await h.client.llm.download({ repo: GEMMA_REPO, path: GEMMA_QUANT });
    expect(queued.files.map((file) => [file.path, file.role, file.state.state])).toEqual([
      [GEMMA_QUANT, 'model', 'queued'],
      ['mmproj-F16.gguf', 'projector', 'queued'],
    ]);
    await waitFor(
      () =>
        states(h, GEMMA_QUANT).includes('downloaded') &&
        states(h, 'mmproj-F16.gguf').includes('downloaded'),
      'both files to land',
    );
    expect(states(h, GEMMA_QUANT)[0]).toBe('queued');
    expect(
      h
        .events('llm.hub')
        .some((event) => event.type === 'llm.hub' && event.data.what === 'installed'),
    ).toBe(true);

    const installed = (await h.client.llm.installed()).models.find(
      (model) => model.id === GEMMA_ID,
    );
    expect(installed).toMatchObject({
      name: 'gemma-4-E4B-it',
      quant: 'Q4_K_M',
      vision: true,
      projector: { name: 'mmproj-F16.gguf' },
      origin: { repo: GEMMA_REPO },
      readOnly: false,
    });
    // the hub now knows the quant is on this PC
    const detail = await h.client.llm.hubDetail({ repo: GEMMA_REPO });
    expect(detail.installed).toBe(true);
    expect(detail.quants[0]?.state).toMatchObject({ state: 'present' });
    // a download never activates the model
    expect((await h.client.settings.get()).llm.local?.active).toBe(QWEN_ID);

    // asked again, the quant answers as present and nothing is queued
    const again = await h.client.llm.download({ repo: GEMMA_REPO, path: GEMMA_QUANT });
    expect(again.files).toHaveLength(1);
    expect(again.files[0]?.state.state).toBe('present');

    // another projector of the repo is fetched by itself; the model keeps the one beside it until it is picked to run with the new one
    const second = await h.client.llm.download({ repo: GEMMA_REPO, path: 'mmproj-Q8_0.gguf' });
    expect(second.files.map((file) => [file.path, file.role])).toEqual([
      ['mmproj-Q8_0.gguf', 'projector'],
    ]);
    await waitFor(
      () => states(h, 'mmproj-Q8_0.gguf').includes('downloaded'),
      'the projector to land',
    );
    expect(
      (await h.client.llm.installed()).models.find((model) => model.id === GEMMA_ID),
    ).toMatchObject({
      projector: { name: 'mmproj-F16.gguf' },
    });
    await h.client.settings.set({
      llm: { local: { models: { [GEMMA_ID]: { projector: 'mmproj-Q8_0.gguf' } } } },
    });
    expect(
      (await h.client.llm.installed()).models.find((model) => model.id === GEMMA_ID),
    ).toMatchObject({
      projector: { name: 'mmproj-Q8_0.gguf' },
    });
  });

  it('lands a newer revision of an installed quant beside the old one, swaps it in and keeps the old one for the undo', async () => {
    const h = await startLlm({ hub: { ttlMs: 0 } });
    await filledList(h);
    await h.client.llm.download({ repo: GEMMA_REPO, path: GEMMA_QUANT });
    await waitFor(() => states(h, GEMMA_QUANT).includes('downloaded'), 'the first revision');
    const place = join(h.root, 'llm', ...GEMMA_ID.split('/'));
    const old = readFileSync(place);
    const gemma = ggufRepos().find((repo) => repo.id === GEMMA_REPO);
    if (gemma === undefined) throw new Error('no Gemma repo');
    // the author pushes a new revision under the same path
    h.hf.add([
      { ...gemma, sha: 'b'.repeat(40), files: { ...gemma.files, [GEMMA_QUANT]: gemmaQ4Bytes() } },
    ]);

    // the studio has read the old card: its cached copy is what a later read finds, so it is forgotten
    rmSync(join(h.dataDir, 'cache', 'hub', 'llm'), { recursive: true, force: true });

    const queued = await h.client.llm.download({ repo: GEMMA_REPO, path: GEMMA_QUANT });
    expect(queued.files[0]?.state.state).toBe('queued');
    await waitFor(
      () => states(h, GEMMA_QUANT).filter((state) => state === 'downloaded').length === 2,
      'the new revision',
    );

    expect(readFileSync(place).equals(gemmaQ4Bytes())).toBe(true);
    expect(readFileSync(place).equals(old)).toBe(false);
    const held = readdirSync(join(h.root, '.onart-deleted'), { recursive: true });
    expect(held.some((entry) => String(entry).endsWith(GEMMA_QUANT))).toBe(true);
    const detail = await h.client.llm.hubDetail({ repo: GEMMA_REPO });
    expect(detail.quants[0]?.state).toMatchObject({ state: 'present' });
  });

  it('stops a queued or running download, and a second stop is a no-op', async () => {
    const h = await startLlm();
    await filledList(h);
    h.hf.hold.add(`${QWEN_REPO}/Qwen3.5-4B-Q4_K_M.gguf`);

    await h.client.llm.download({ repo: QWEN_REPO, path: 'Qwen3.5-4B-Q4_K_M.gguf' });
    await waitFor(() => states(h, 'Qwen3.5-4B-Q4_K_M.gguf').includes('downloading'), 'the body');
    expect(
      await h.client.llm.cancelDownload({ repo: QWEN_REPO, path: 'Qwen3.5-4B-Q4_K_M.gguf' }),
    ).toEqual({
      cancelled: true,
    });
    expect(states(h, 'Qwen3.5-4B-Q4_K_M.gguf').at(-1)).toBe('cancelled');
    expect(
      await h.client.llm.cancelDownload({ repo: QWEN_REPO, path: 'Qwen3.5-4B-Q4_K_M.gguf' }),
    ).toEqual({
      cancelled: false,
    });
  });

  it('is listed by models.downloads while it runs, as a GGUF file of its repo', async () => {
    const h = await startLlm();
    await filledList(h);
    h.hf.hold.add(`${QWEN_REPO}/Qwen3.5-4B-Q4_K_M.gguf`);
    await h.client.llm.download({ repo: QWEN_REPO, path: 'Qwen3.5-4B-Q4_K_M.gguf' });
    await waitFor(() => states(h, 'Qwen3.5-4B-Q4_K_M.gguf').includes('downloading'), 'the body');

    const { downloads } = await h.client.models.downloads();

    expect(downloads).toMatchObject([
      { catalog: 'llm', repo: QWEN_REPO, path: 'Qwen3.5-4B-Q4_K_M.gguf', state: 'downloading' },
    ]);
    await h.client.llm.cancelDownload({ repo: QWEN_REPO, path: 'Qwen3.5-4B-Q4_K_M.gguf' });
  });
});

describe('a gated GGUF repo with and without a token', () => {
  it('lists the repo locked and refuses its download with no token, then downloads it, verified and carrying the token to Hugging Face only, once the token is stored', async () => {
    const h = await startLlm();
    h.hf.add([gatedGgufRepo()]);
    h.hf.token = TOKEN;
    const row = async () =>
      LlmHubListSchema.parse(await h.client.llm.hubList({})).items.find(
        (item) => item.repo === GATED_REPO,
      );

    expect((await row())?.needsKey).toBe('huggingface');
    expect((await h.client.llm.hubDetail({ repo: GATED_REPO })).needsKey).toBe('huggingface');
    expect(
      await refusalOf(h.client.llm.download({ repo: GATED_REPO, path: GATED_QUANT })),
    ).toMatchObject({ code: 'CONFLICT', data: { reason: 'gated' } });
    expect(h.hf.authed).toEqual([]);

    await h.client.settings.set({ sourceKeys: { huggingface: TOKEN } });
    await waitFor(async () => (await row())?.needsKey === undefined, 'the row unlocking');
    expect((await h.client.llm.hubDetail({ repo: GATED_REPO })).needsKey).toBeUndefined();

    await h.client.llm.download({ repo: GATED_REPO, path: GATED_QUANT });
    await waitFor(() => states(h, GATED_QUANT).includes('downloaded'), 'the download');
    expect(readdirSync(join(h.root, 'llm', 'hf', GATED_REPO), { recursive: true })).toContain(
      GATED_QUANT,
    );
    expect(h.hf.authed.some((line) => line.includes(`/${GATED_REPO}/resolve/`))).toBe(true);

    await h.client.settings.set({ sourceKeys: { huggingface: '' } });
    await waitFor(async () => (await row())?.needsKey === 'huggingface', 'the row locking');
  });
});
