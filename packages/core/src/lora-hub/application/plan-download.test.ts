import { describe, expect, it } from 'vitest';

import {
  HUB_MODEL,
  HUB_ROOT,
  OTHER_HEADER,
  fakeSha,
  hubError,
  makeHubWorld,
} from '../../testing/index.ts';

const ID = 'owner/Ink-Repo';

const ready = async (w: ReturnType<typeof makeHubWorld>, path = 'lora.safetensors') => {
  await w.list({ model: HUB_MODEL });
  return w.plan({ model: HUB_MODEL, repo: ID, path });
};

describe('planning a LoRA download', () => {
  it('plans the pinned source, the folder, the root and the origin to store', async () => {
    const w = makeHubWorld();
    w.seed({
      id: ID,
      files: [{ path: 'v2/ink.safetensors', bytes: 7_000 }],
      detailed: {
        instancePrompt: 'inkwash',
        license: 'other',
        tags: ['lora', 'nsfw'],
        pipelineTag: 'image-to-image',
      },
    });

    const plan = await ready(w, 'v2/ink.safetensors');
    const revision = w.client.content.repos[ID]?.sha ?? '';

    expect(plan).toMatchObject({
      kind: 'ready',
      root: HUB_ROOT,
      source: {
        url: `https://huggingface.co/${ID}/resolve/${revision}/v2/ink.safetensors`,
        bytes: 7_000,
        sha256: fakeSha(`${ID}/v2/ink.safetensors`),
        folder: 'loras/hf/owner/Ink-Repo/v2',
      },
      plan: {
        folder: 'loras/hf/owner/Ink-Repo/v2',
        name: 'ink.safetensors',
        catalogName: 'hf\\owner\\Ink-Repo\\v2\\ink.safetensors',
      },
      origin: {
        sha256: fakeSha(`${ID}/v2/ink.safetensors`),
        repo: ID,
        revision,
        path: 'v2/ink.safetensors',
        label: 'Ink-Repo',
        triggerWords: ['inkwash'],
        triggerSource: 'card',
        license: 'other',
        nsfw: true,
        kind: 'edit',
        downloadedAt: Date.parse('2026-10-18T10:00:00.000Z'),
      },
      file: { path: 'v2/ink.safetensors', compatibility: 'compatible', state: { state: 'queued' } },
    });
  });

  it('takes trigger words from the README for the origin when the card has none', async () => {
    const w = makeHubWorld();
    w.seed({ id: ID, readme: 'Trigger word: from-readme' });

    const plan = await ready(w);

    expect(plan).toMatchObject({
      origin: { triggerWords: ['from-readme'], triggerSource: 'readme' },
    });
  });

  it("keeps the README and at most three widget prompts as the origin's card", async () => {
    const w = makeHubWorld();
    w.seed({
      id: ID,
      readme: 'Use the inkwash style for portraits.',
      detailed: {
        widget: [
          { prompt: 'one' },
          { prompt: '-' },
          { prompt: 'two' },
          { prompt: 'three' },
          { prompt: 'four' },
        ],
      },
    });

    const plan = await ready(w);

    expect(plan).toMatchObject({
      origin: {
        card: { readme: 'Use the inkwash style for portraits.', examples: ['one', 'two', 'three'] },
      },
    });
  });

  it('keeps no card when the repo has no README', async () => {
    const w = makeHubWorld();
    w.seed({ id: ID });

    const plan = await ready(w);

    expect(plan.kind === 'ready' && plan.origin.card).toBeUndefined();
  });

  it('reads the header now when it is unchecked, and uses the cache when it is not', async () => {
    const w = makeHubWorld();
    w.seed({ id: ID });

    await ready(w);
    await w.plan({ model: HUB_MODEL, repo: ID, path: 'lora.safetensors' });

    expect(w.client.calls.filter((call) => call.startsWith('header:'))).toHaveLength(1);
  });

  it('offers a file the tensor names say is for another model, marked incompatible', async () => {
    const w = makeHubWorld();
    w.seed({ id: ID, files: [{ path: 'old.safetensors', header: OTHER_HEADER }] });

    expect(await ready(w, 'old.safetensors')).toMatchObject({
      kind: 'ready',
      file: { compatibility: 'incompatible' },
    });
  });

  it('lets an unrecognised file through, marked unknown', async () => {
    const w = makeHubWorld();
    w.seed({ id: ID, files: [{ path: 'odd.safetensors', header: { __metadata__: {} } }] });

    expect(await ready(w, 'odd.safetensors')).toMatchObject({
      kind: 'ready',
      file: { compatibility: 'unknown' },
    });
  });

  it('refuses a repo or a file the list does not hold', async () => {
    const w = makeHubWorld();
    w.seed({ id: ID, files: [{ path: 'a.safetensors' }] });
    await w.list({ model: HUB_MODEL });

    await expect(
      w.plan({ model: HUB_MODEL, repo: 'x/y', path: 'a.safetensors' }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      w.plan({ model: HUB_MODEL, repo: ID, path: 'b.safetensors' }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      w.plan({ model: HUB_MODEL, repo: ID, path: '../a.safetensors' }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('refuses a gated repo while no token is stored, and plans it once one is', async () => {
    const w = makeHubWorld();
    w.seed({ id: ID, listed: { gated: true } });
    await expect(ready(w)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'gated' },
    });

    const stored = makeHubWorld({ tokenSet: true });
    stored.seed({ id: ID, listed: { gated: true } });
    expect(await ready(stored)).toMatchObject({ kind: 'ready' });
  });

  it('says `denied`, with the source’s own words, when the token is sent and Hugging Face still refuses the account', async () => {
    const w = makeHubWorld({ tokenSet: true });
    w.seed({ id: ID, listed: { gated: true } });
    w.client.header = () =>
      Promise.reject(
        hubError('gated', {
          keySent: true,
          message: 'Access to model owner/Ink-Repo is restricted',
        }),
      );

    await expect(ready(w)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'denied', message: 'Access to model owner/Ink-Repo is restricted' },
    });
  });

  it('refuses a path Windows cannot save', async () => {
    const w = makeHubWorld();
    w.seed({
      id: ID,
      files: [{ path: 'bad:name.safetensors' }, { path: 'my folder/a.safetensors' }],
    });

    await expect(ready(w, 'bad:name.safetensors')).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'path' },
    });
    await expect(
      w.plan({ model: HUB_MODEL, repo: ID, path: 'my folder/a.safetensors' }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'path' },
    });
  });

  it('puts the file in the first root that is not read-only, and refuses when there is none', async () => {
    const mixed = makeHubWorld({
      roots: [
        { path: 'F:\\ReadOnly', readOnly: true },
        { path: 'E:\\Writable', readOnly: false },
        { path: 'G:\\Other', readOnly: false },
      ],
    });
    mixed.seed({ id: ID });
    expect(await ready(mixed)).toMatchObject({ root: 'E:\\Writable' });

    const none = makeHubWorld({ roots: [{ path: 'F:\\ReadOnly', readOnly: true }] });
    none.seed({ id: ID });
    await expect(ready(none)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'no-model-root' },
    });
  });

  it('answers present, without a header read, for an installed file', async () => {
    const w = makeHubWorld();
    w.seed({ id: ID });
    w.install('mine.safetensors', fakeSha(`${ID}/lora.safetensors`));

    const plan = await ready(w);

    expect(plan).toMatchObject({
      kind: 'present',
      file: { state: { state: 'present', name: 'mine.safetensors' } },
    });
    expect(w.client.calls.filter((call) => call.startsWith('header:'))).toEqual([]);
  });

  it('refuses a new revision of an installed path (same path, other hash, same size) as outdated', async () => {
    const w = makeHubWorld();
    w.seed({ id: ID, files: [{ path: 'lora.safetensors', bytes: 1_000 }] });
    w.install('hf\\owner\\Ink-Repo\\lora.safetensors', fakeSha('the-old-revision'), 1_000);
    await w.catalog.list();
    await w.catalog.settled();

    const refusal = await ready(w).catch((error: unknown) => error);

    expect(refusal).toMatchObject({
      code: 'CONFLICT',
      details: {
        reason: 'outdated',
        repo: ID,
        path: 'lora.safetensors',
        installed: 'hf\\owner\\Ink-Repo\\lora.safetensors',
      },
    });
    expect(w.client.calls.filter((call) => call.startsWith('header:'))).toEqual([]);
  });

  it('answers active for a file already in the queue', async () => {
    const w = makeHubWorld();
    w.seed({ id: ID });
    w.downloads.queue.set(`${ID}:lora.safetensors`, {
      state: 'downloading',
      received: 1,
      total: 1_000,
      percent: 0,
    });

    expect(await ready(w)).toMatchObject({
      kind: 'active',
      file: { state: { state: 'downloading' } },
    });
  });

  it('says offline or rate-limited when the header cannot be read for want of a network', async () => {
    const w = makeHubWorld();
    w.seed({ id: ID });
    await w.list({ model: HUB_MODEL });
    await w.loader.load(ID, {});
    w.client.content.headers[`${ID}:lora.safetensors`] = undefined;
    w.client.fail(hubError('offline'));
    await expect(
      w.plan({ model: HUB_MODEL, repo: ID, path: 'lora.safetensors' }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'offline' },
    });

    w.client.fail(hubError('rate-limited', { retryAt: 1 }));
    await expect(
      w.plan({ model: HUB_MODEL, repo: ID, path: 'lora.safetensors' }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'rate-limited' },
    });
  });
});
