import { describe, expect, it } from 'vitest';

import { HUB_MODEL, HUB_ROOT, hubError, makeHubWorld } from '../../testing/index.ts';
import { civitaiModel } from '../testing/index.ts';

const BASE = 'SDXL 1.0';

/** A world whose family has the Civitai base name {@link BASE}. */
const civitaiWorld = (options: Parameters<typeof makeHubWorld>[0] = {}) =>
  makeHubWorld({ civitaiBases: [BASE], ...options });

describe('Civitai in the LoRA list', () => {
  it('lists Civitai models beside Hugging Face repos, each under its provider, asking for the key and none locked while no key is stored (it is tried without one)', async () => {
    const w = civitaiWorld();
    w.seed({ id: 'owner/hf-lora' });
    w.civitai.models.push(civitaiModel(5, BASE));

    const answer = await w.list({ model: HUB_MODEL });

    expect(answer.sources).toEqual(['huggingface', 'civitai']);
    expect(
      answer.items.map((row) => [row.repo, row.provider, row.needsKey, row.keyLocked]),
    ).toEqual([
      ['civitai/5', 'civitai', 'civitai', undefined],
      ['owner/hf-lora', 'huggingface', undefined, undefined],
    ]);
  });

  it('lists a Civitai model as an ordinary row once the key is stored, with its file, its picture and the base it was made for', async () => {
    const w = civitaiWorld({ civitaiKey: true });
    w.civitai.models.push(civitaiModel(5, BASE));

    const [row] = (await w.list({ model: HUB_MODEL })).items;

    expect(row?.needsKey).toBeUndefined();
    expect(row?.base).toBe(BASE);
    expect(row?.files?.map((file) => [file.path, file.state.state])).toEqual([
      ['50/model_5.safetensors', 'missing'],
    ]);
    expect(row?.thumb).toMatch(/^\/hub\/images\//);
  });

  it('asks Civitai for the family’s base names, and for the typed search as its query', async () => {
    const w = civitaiWorld();
    w.civitai.models.push(civitaiModel(5, BASE), civitaiModel(6, BASE, { name: 'Ink wash' }));

    const typed = await w.list({ model: HUB_MODEL, search: 'ink' });

    expect(typed.items.map((row) => row.repo)).toEqual(['civitai/6']);
    expect(w.civitai.calls).toContain(`list:${BASE}|ink`);
  });

  it('lists no Civitai row for a family with no Civitai base name, and says its sources are Hugging Face only', async () => {
    const w = makeHubWorld();
    w.seed({ id: 'owner/hf-lora' });
    w.civitai.models.push(civitaiModel(5, BASE));

    const answer = await w.list({ model: HUB_MODEL });

    expect(answer.sources).toEqual(['huggingface']);
    expect(answer.items.map((row) => row.repo)).toEqual(['owner/hf-lora']);
    expect(w.civitai.calls).toEqual([]);
  });

  it('keeps Hugging Face’s rows when Civitai is offline, and says the list is not fresh', async () => {
    const w = civitaiWorld();
    w.seed({ id: 'owner/hf-lora' });
    w.civitai.fail(hubError('offline'));

    const answer = await w.list({ model: HUB_MODEL });

    expect(answer.items.map((row) => row.repo)).toEqual(['owner/hf-lora']);
    expect(answer.fetch.state).toBe('offline');
  });

  it('never takes a Hugging Face repo of Civitai’s namespace for a row', async () => {
    const w = civitaiWorld();
    w.seed({ id: 'civitai/123' });
    w.seed({ id: 'civitai/some-lora' });
    w.seed({ id: 'Civitai/456' });
    w.seed({ id: 'owner/hf-lora' });

    const answer = await w.list({ model: HUB_MODEL });

    expect(answer.items.map((row) => row.repo)).toEqual(['owner/hf-lora']);
  });

  it('lists only the versions made for the family’s base on its row', async () => {
    const w = civitaiWorld({ civitaiKey: true });
    const model = civitaiModel(5, BASE);
    const [first] = model.versions;
    const file = first?.files[0];
    if (first === undefined || file === undefined) {
      throw new Error('a test model has a version with a file');
    }
    const pony = {
      ...first,
      id: 51,
      baseModel: 'Pony',
      files: [{ ...file, name: 'pony.safetensors' }],
    };
    w.civitai.models.push({ ...model, versions: [first, pony] });

    const [row] = (await w.list({ model: HUB_MODEL })).items;

    expect(row?.files?.map((file) => file.path)).toEqual(['50/model_5.safetensors']);
  });
});

describe('a Civitai page', () => {
  it('shows the trigger words, the licence, the base, the description and the pictures, with no lock, and reads no file header', async () => {
    const w = civitaiWorld();
    w.civitai.models.push(civitaiModel(5, BASE, { commercial: ['Sell'] }));
    await w.list({ model: HUB_MODEL });

    const page = await w.detail({ model: HUB_MODEL, repo: 'civitai/5' });

    expect(page).toMatchObject({
      provider: 'civitai',
      base: BASE,
      triggerWords: ['trigger one', 'trigger two'],
      triggerSource: 'card',
      license: 'civitai-sell',
      licenseClass: 'yes',
      url: 'https://civitai.com/models/5',
    });
    expect([page.needsKey, page.keyLocked]).toEqual(['civitai', undefined]);
    expect(page.images).toHaveLength(1);
    expect(page.readme).toContain('About model 5');
    expect(w.client.calls.filter((call) => call.startsWith('header'))).toEqual([]);
  });

  it('answers NOT_FOUND for a model Civitai does not have', async () => {
    const w = civitaiWorld();

    await expect(w.detail({ model: HUB_MODEL, repo: 'civitai/404' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('planning a Civitai download', () => {
  const input = { model: HUB_MODEL, repo: 'civitai/5', path: '50/model_5.safetensors' };

  it('plans the download with no key stored: Civitai is tried without one', async () => {
    const w = civitaiWorld();
    w.civitai.models.push(civitaiModel(5, BASE));

    await expect(w.plan(input)).resolves.toMatchObject({ kind: 'ready' });
  });

  it('plans the version’s file pinned by its SHA256 into the model’s LoRA folder, with the Civitai page as its origin', async () => {
    const w = civitaiWorld({ civitaiKey: true });
    const model = civitaiModel(5, BASE);
    w.civitai.models.push(model);

    const plan = await w.plan(input);

    expect(plan).toMatchObject({
      kind: 'ready',
      root: HUB_ROOT,
      source: {
        url: 'https://civitai.com/api/download/models/50',
        bytes: 1024 * 1024,
        sha256: model.versions[0]?.files[0]?.sha256?.toLowerCase(),
        folder: 'loras/civitai/5/50',
      },
      plan: { catalogName: 'civitai\\5\\50\\model_5.safetensors' },
      origin: {
        repo: 'civitai/5',
        path: '50/model_5.safetensors',
        triggerWords: ['trigger one', 'trigger two'],
        triggerSource: 'card',
        license: 'civitai-use',
      },
    });
    expect(w.client.calls.filter((call) => call.startsWith('header'))).toEqual([]);
  });

  it('answers NOT_FOUND for a file the model has not', async () => {
    const w = civitaiWorld({ civitaiKey: true });
    w.civitai.models.push(civitaiModel(5, BASE));

    await expect(w.plan({ ...input, path: '99/other.safetensors' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('a Civitai model that refused a download made without a key', () => {
  const input = { model: HUB_MODEL, repo: 'civitai/5', path: '50/model_5.safetensors' };

  /** A world with two Civitai models, the first of which has refused. */
  const refusedWorld = async () => {
    const w = civitaiWorld();
    w.civitai.models.push(civitaiModel(5, BASE), civitaiModel(6, BASE));
    await w.list({ model: HUB_MODEL });
    w.refusals.add('civitai/5');
    return w;
  };

  it('is locked in the list and on its page, and refused up front, while no other model is', async () => {
    const w = await refusedWorld();

    const rows = (await w.list({ model: HUB_MODEL })).items;
    const page = await w.detail({ model: HUB_MODEL, repo: 'civitai/5' });

    expect(rows.map((row) => [row.repo, row.needsKey, row.keyLocked])).toEqual([
      ['civitai/5', 'civitai', true],
      ['civitai/6', 'civitai', undefined],
    ]);
    expect([page.needsKey, page.keyLocked]).toEqual(['civitai', true]);
    await expect(w.plan(input)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'gated', source: 'civitai' },
    });
    await expect(
      w.plan({ ...input, repo: 'civitai/6', path: '60/model_6.safetensors' }),
    ).resolves.toMatchObject({ kind: 'ready' });
  });

  it('is unlocked, and forgotten, once a Civitai key is stored', async () => {
    const w = await refusedWorld();

    w.stored.civitai = true;

    const rows = (await w.list({ model: HUB_MODEL })).items;
    expect(rows.map((row) => row.needsKey)).toEqual([undefined, undefined]);
    await expect(w.plan(input)).resolves.toMatchObject({ kind: 'ready' });
    w.stored.civitai = false;
    expect(w.refusals.ids()).toEqual([]);
  });

  it('is not remembered when the refusal came with a key stored (that is the key’s), nor for a Hugging Face repo', () => {
    const w = civitaiWorld({ civitaiKey: true });

    w.refusals.add('civitai/5');
    w.stored.civitai = false;
    w.refusals.add('owner/hf-lora');

    expect(w.refusals.ids()).toEqual([]);
  });

  it('forgets the oldest refusals past its bound', () => {
    const w = civitaiWorld();

    for (let id = 1; id <= 300; id += 1) {
      w.refusals.add(`civitai/${String(id)}`);
    }

    const kept = w.refusals.ids();
    expect(kept.length).toBeLessThan(300);
    expect(kept.at(-1)).toBe('civitai/300');
    expect(kept).not.toContain('civitai/1');
  });
});
