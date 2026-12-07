import { describe, expect, it } from 'vitest';

import { makeAdapterRegistry } from '../../generation/index.ts';
import {
  FAKE_LORAS,
  flux2LikeHeader,
  krea2LikeHeader,
  loraPair,
  makeFakeAdapter,
  makeMemoryLoraFiles,
  makeMemoryLoraHashCache,
  makeMemoryLoraOrigins,
  makeMemoryLoraTriggers,
  makeRecordingFolderOpener,
  qwenLikeHeader,
  safetensorsHeader,
  sha256OfText,
} from '../../testing/index.ts';
import { makeLoraCatalog } from './lora-catalog.ts';
import { makeListLoras, makeOpenLoraFolder } from './lora-use-cases.ts';

import type { HashRecord, LoraOrigin } from './ports.ts';

const DESKTOP = 'C:\\Models\\loras';
const SHARED = 'D:\\Shared\\loras';
const MODEL = makeFakeAdapter(FAKE_LORAS).manifest;

const setup = (initialHashes: Record<string, HashRecord> = {}) => {
  const files = makeMemoryLoraFiles();
  const hashes = makeMemoryLoraHashCache(initialHashes);
  const triggers = makeMemoryLoraTriggers();
  const origins = makeMemoryLoraOrigins();
  const hashErrors: string[] = [];
  const catalog = makeLoraCatalog({
    files,
    hashes,
    triggers,
    origins,
    folders: () => [DESKTOP, SHARED],
    onHashError: (_error, path) => hashErrors.push(path),
  });
  return { files, hashes, triggers, origins, catalog, hashErrors };
};

describe('the catalog lists, judges and hashes', () => {
  it('orders compatible first, then unrecognised, then incompatible, with reasons', async () => {
    const { files, catalog } = setup();
    files.put(`${DESKTOP}\\zeta.safetensors`, { header: qwenLikeHeader(), content: 'z' });
    files.put(`${DESKTOP}\\krea.safetensors`, { header: krea2LikeHeader(), content: 'k' });
    files.put(`${DESKTOP}\\broken.safetensors`, { header: 'Not a safetensors file', content: 'b' });
    files.put(`${SHARED}\\sub\\alpha.safetensors`, { header: qwenLikeHeader(), content: 'a' });
    files.put(`${SHARED}\\flux.safetensors`, { header: flux2LikeHeader(), content: 'f' });
    files.put(`${DESKTOP}\\notes.txt`, { header: {} });

    const entries = await catalog.list(MODEL);

    expect(entries.map((entry) => [entry.name, entry.compatibility])).toEqual([
      ['sub\\alpha.safetensors', 'compatible'],
      ['zeta.safetensors', 'compatible'],
      ['broken.safetensors', 'unknown'],
      ['flux.safetensors', 'incompatible'],
      ['krea.safetensors', 'incompatible'],
    ]);
    expect(entries.find((entry) => entry.name === 'broken.safetensors')?.reason).toBe(
      'Not a safetensors file',
    );
    expect(entries[0]).toMatchObject({
      path: {
        win: `${SHARED}\\sub\\alpha.safetensors`,
        wsl: '/mnt/d/Shared/loras/sub/alpha.safetensors',
      },
      sizeBytes: 1,
      modifiedAt: '1970-01-01T00:00:01.000Z',
      triggerWords: [],
    });
  });

  it('judges nothing without a model, and every file as not taken by a model with no LoRAs', async () => {
    const { files, catalog } = setup();
    files.put(`${DESKTOP}\\a.safetensors`, { header: qwenLikeHeader() });

    expect((await catalog.list())[0]).toMatchObject({
      compatibility: 'unknown',
      reason: 'No model chosen',
    });
    const plain = makeFakeAdapter().manifest;
    expect((await catalog.list(plain))[0]).toMatchObject({
      compatibility: 'incompatible',
      reason: 'Fake model takes no LoRAs',
    });
  });

  it('shows a file dropped into a folder on the next call, with no restart', async () => {
    const { files, catalog } = setup();
    expect(await catalog.list(MODEL)).toEqual([]);

    files.put(`${DESKTOP}\\new.safetensors`, { header: qwenLikeHeader(), content: 'n' });

    expect((await catalog.list(MODEL)).map((entry) => entry.name)).toEqual(['new.safetensors']);
    files.remove(`${DESKTOP}\\new.safetensors`);
    expect(await catalog.list(MODEL)).toEqual([]);
  });

  it('lets the first folder win a name clash, like ComfyUI', async () => {
    const { files, catalog } = setup();
    files.put(`${SHARED}\\same.safetensors`, { header: krea2LikeHeader(), content: 'shared' });
    files.put(`${DESKTOP}\\SAME.safetensors`, { header: qwenLikeHeader(), content: 'desktop' });

    const entries = await catalog.list(MODEL);

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ name: 'SAME.safetensors', compatibility: 'compatible' });
  });

  it('fills sha256 in the background and reads each header and file once', async () => {
    const { files, catalog } = setup();
    files.put(`${DESKTOP}\\a.safetensors`, { header: qwenLikeHeader(), content: 'aaa' });

    const first = await catalog.list(MODEL);
    expect(first[0]?.sha256).toBeNull();
    await catalog.settled();
    const second = await catalog.list(MODEL);
    await catalog.list(MODEL);
    await catalog.settled();

    expect(second[0]?.sha256).toBe(sha256OfText('aaa'));
    expect(files.hashed).toHaveLength(1);
    expect(files.headerReads).toHaveLength(1);
  });

  it('keeps hashes between runs by size and modification time, and rehashes a changed file', async () => {
    const run1 = setup();
    run1.files.put(`${DESKTOP}\\a.safetensors`, {
      header: qwenLikeHeader(),
      content: 'aaa',
      mtimeMs: 5,
    });
    await run1.catalog.list(MODEL);
    await run1.catalog.settled();
    const saved = run1.hashes.records;
    expect(Object.keys(saved)).toEqual([`${DESKTOP}\\a.safetensors`.toLowerCase()]);

    const run2 = setup(saved);
    run2.files.put(`${DESKTOP}\\a.safetensors`, {
      header: qwenLikeHeader(),
      content: 'aaa',
      mtimeMs: 5,
    });
    expect((await run2.catalog.list(MODEL))[0]?.sha256).toBe(sha256OfText('aaa'));
    expect(run2.files.hashed).toEqual([]);

    run2.files.put(`${DESKTOP}\\a.safetensors`, {
      header: qwenLikeHeader(),
      content: 'bbbb',
      mtimeMs: 6,
    });
    await run2.catalog.list(MODEL);
    await run2.catalog.settled();
    expect((await run2.catalog.list(MODEL))[0]?.sha256).toBe(sha256OfText('bbbb'));
  });

  it('leaves a file it cannot hash without sha256 and tells the hook once', async () => {
    const { files, catalog, hashErrors } = setup();
    files.put(`${DESKTOP}\\a.safetensors`, { header: qwenLikeHeader(), content: 'a' });
    files.failHash(`${DESKTOP}\\a.safetensors`);

    await catalog.list(MODEL);
    await catalog.settled();
    await catalog.list(MODEL);
    await catalog.settled();

    expect((await catalog.list(MODEL))[0]?.sha256).toBeNull();
    expect(hashErrors).toEqual([`${DESKTOP}\\a.safetensors`]);
  });
});

describe('resolve', () => {
  it('waits for the hash and applies the manifest default strength', async () => {
    const { files, catalog } = setup();
    files.put(`${DESKTOP}\\sub\\a.safetensors`, { header: qwenLikeHeader(), content: 'aaa' });

    const result = await catalog.resolve(MODEL, [{ name: 'SUB/a' }]);

    expect(result).toEqual({
      loras: [{ name: 'sub\\a.safetensors', sha256: sha256OfText('aaa'), strength: 1 }],
      warnings: [],
    });
  });

  it('marks a file with text-encoder tensors when the model can apply them, and warns when it cannot', async () => {
    const { files, catalog } = setup();
    const withEncoder = {
      ...qwenLikeHeader(),
      ...safetensorsHeader(
        loraPair('lora_te1_text_model_encoder_layers_0_self_attn_q_proj', 8, [768, 768]),
      ),
    };
    files.put(`${DESKTOP}\\te.safetensors`, { header: withEncoder, content: 't' });
    files.put(`${DESKTOP}\\plain.safetensors`, { header: qwenLikeHeader(), content: 'p' });
    const takes = makeFakeAdapter({ ...FAKE_LORAS, encoder: true }).manifest;

    const applied = await catalog.resolve(takes, [{ name: 'te' }, { name: 'plain' }]);
    expect(applied.loras.map((lora) => lora.encoder)).toEqual([true, undefined]);
    expect(applied.warnings).toEqual([]);

    const dropped = await catalog.resolve(MODEL, [{ name: 'te' }]);
    expect(dropped.loras[0]).not.toHaveProperty('encoder');
    expect(dropped.warnings).toHaveLength(1);
  });

  it('fails INVALID_INPUT for a file it cannot hash', async () => {
    const { files, catalog } = setup();
    files.put(`${DESKTOP}\\a.safetensors`, { header: qwenLikeHeader(), content: 'a' });
    files.failHash(`${DESKTOP}\\a.safetensors`);

    await expect(catalog.resolve(MODEL, [{ name: 'a' }])).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('refuses a model that takes no LoRAs', async () => {
    const { catalog } = setup();

    await expect(
      catalog.resolve(makeFakeAdapter().manifest, [{ name: 'a' }]),
    ).rejects.toMatchObject({
      code: 'UNSUPPORTED_BY_MODEL',
    });
  });
});

describe('label and trigger source', () => {
  it('labels a file by its stem without folders and extension, and names where its words came from', async () => {
    const { files, catalog } = setup();
    files.put(`${DESKTOP}\\sub\\ink.safetensors`, {
      header: qwenLikeHeader({ metadata: { trigger_word: 'inkwash' } }),
      content: 'a',
    });
    files.put(`${DESKTOP}\\plain.safetensors`, { header: qwenLikeHeader(), content: 'b' });
    const byName = async () =>
      new Map((await catalog.list(MODEL)).map((entry) => [entry.name, entry]));

    expect((await byName()).get('sub\\ink.safetensors')).toMatchObject({
      label: 'ink',
      triggerSource: 'file',
    });
    expect((await byName()).get('plain.safetensors')).toMatchObject({
      label: 'plain',
      triggerWords: [],
      triggerSource: null,
    });

    await catalog.setTriggerWords('plain', ['ohwx']);
    await catalog.setTriggerWords('sub/ink', ['mine']);
    expect((await byName()).get('plain.safetensors')).toMatchObject({ triggerSource: 'user' });
    expect((await byName()).get('sub\\ink.safetensors')).toMatchObject({ triggerSource: 'user' });
    await catalog.setTriggerWords('sub/ink', []);
    expect((await byName()).get('sub\\ink.safetensors')).toMatchObject({ triggerSource: 'file' });
  });
});

const originOf = (content: string, overrides: Partial<LoraOrigin> = {}): LoraOrigin => ({
  sha256: sha256OfText(content),
  repo: 'owner/Ink-Repo',
  revision: 'a'.repeat(40),
  path: 'ink.safetensors',
  label: 'Ink-Repo',
  triggerWords: [],
  triggerSource: null,
  nsfw: false,
  kind: 'image',
  downloadedAt: 1_000,
  ...overrides,
});

describe('origins', () => {
  const HF = `${DESKTOP}\\hf\\owner\\Ink-Repo`;

  it('joins an origin by sha256: the entry carries it, the repo’s label and its page', async () => {
    const { files, origins, catalog } = setup();
    files.put(`${HF}\\ink.safetensors`, { header: qwenLikeHeader(), content: 'ink' });
    files.put(`${DESKTOP}\\plain.safetensors`, { header: qwenLikeHeader(), content: 'plain' });
    origins.put(originOf('ink'));
    await catalog.list(MODEL);
    await catalog.settled();

    const byName = new Map((await catalog.list(MODEL)).map((entry) => [entry.name, entry]));

    expect(byName.get('hf\\owner\\Ink-Repo\\ink.safetensors')).toMatchObject({
      label: 'Ink-Repo',
      origin: {
        repo: 'owner/Ink-Repo',
        revision: 'a'.repeat(40),
        path: 'ink.safetensors',
        url: 'https://huggingface.co/owner/Ink-Repo',
      },
    });
    expect(byName.get('plain.safetensors')).toMatchObject({ label: 'plain' });
    expect(byName.get('plain.safetensors')).not.toHaveProperty('origin');
  });

  it('labels two files of one repo as "<repo> / <stem>"', async () => {
    const { files, origins, catalog } = setup();
    files.put(`${HF}\\a.safetensors`, { header: qwenLikeHeader(), content: 'one' });
    files.put(`${HF}\\v2\\b.safetensors`, { header: qwenLikeHeader(), content: 'two' });
    origins.put(originOf('one'));
    origins.put(originOf('two'));
    await catalog.list(MODEL);
    await catalog.settled();

    expect((await catalog.list(MODEL)).map((entry) => entry.label)).toEqual([
      'Ink-Repo / a',
      'Ink-Repo / b',
    ]);
  });

  it('puts the trigger sources in order: lead, card, file, readme, examples', async () => {
    const { files, origins, triggers, catalog } = setup();
    const words = async () => {
      await catalog.list(MODEL);
      await catalog.settled();
      const [entry] = await catalog.list(MODEL);
      return [entry?.triggerSource, entry?.triggerWords];
    };
    const fileHeader = qwenLikeHeader({ metadata: { trigger_word: 'from-file' } });
    files.put(`${HF}\\ink.safetensors`, { header: fileHeader, content: 'ink' });
    await catalog.list(MODEL);
    await catalog.settled();

    origins.put(originOf('ink', { triggerWords: ['from-readme'], triggerSource: 'readme' }));
    expect(await words()).toEqual(['file', ['from-file']]);

    origins.put(originOf('ink', { triggerWords: ['from-card'], triggerSource: 'card' }));
    expect(await words()).toEqual(['card', ['from-card']]);

    triggers.set('hf\\owner\\Ink-Repo\\ink.safetensors', ['mine']);
    expect(await words()).toEqual(['user', ['mine']]);

    triggers.clear('hf\\owner\\Ink-Repo\\ink.safetensors');
    files.put(`${HF}\\ink.safetensors`, {
      header: qwenLikeHeader(),
      content: 'ink',
      mtimeMs: 2_000,
    });
    origins.put(originOf('ink', { triggerWords: ['from-examples'], triggerSource: 'examples' }));
    expect(await words()).toEqual(['examples', ['from-examples']]);

    origins.put(originOf('ink'));
    expect(await words()).toEqual([null, []]);
  });

  it('keeps the user’s edit apart from the derived words and returns them when it is cleared', async () => {
    const { files, origins, catalog } = setup();
    files.put(`${HF}\\ink.safetensors`, { header: qwenLikeHeader(), content: 'ink' });
    await catalog.list(MODEL);
    await catalog.settled();
    origins.put(originOf('ink', { triggerWords: ['l3n0v0'], triggerSource: 'card' }));

    const name = 'hf\\owner\\Ink-Repo\\ink';
    expect(await catalog.setTriggerWords(name, ['mine'])).toMatchObject({ triggerWords: ['mine'] });
    expect(await catalog.setTriggerWords(name, [])).toMatchObject({ triggerWords: ['l3n0v0'] });
  });
});

describe('rememberHash', () => {
  const PATH = `${DESKTOP}\\hf\\owner\\Repo\\x.safetensors`;

  it('lets the next scan take the verified hash with no hashing, saves it, and joins the origin at once', async () => {
    const { files, hashes, origins, catalog } = setup();
    const sha = sha256OfText('payload');
    origins.put(originOf('payload', { label: 'Repo' }));
    catalog.rememberHash(PATH.toUpperCase(), sha);
    files.put(PATH, { header: qwenLikeHeader(), content: 'payload' });

    const [entry] = await catalog.list(MODEL);
    await catalog.settled();

    expect(entry).toMatchObject({ sha256: sha, label: 'Repo' });
    expect(entry?.origin?.repo).toBe('owner/Ink-Repo');
    expect(files.hashed).toEqual([]);
    expect(hashes.records[PATH.toLowerCase()]?.sha256).toBe(sha);
  });

  it('sets the hash of a file the catalog has seen but not hashed yet', async () => {
    const { files, catalog } = setup();
    files.put(PATH, { header: qwenLikeHeader(), content: 'payload' });
    files.failHash(PATH);
    const [before] = await catalog.list(MODEL);
    await catalog.settled();
    expect(before?.sha256).toBeNull();

    catalog.rememberHash(PATH, sha256OfText('payload'));

    expect((await catalog.list(MODEL))[0]?.sha256).toBe(sha256OfText('payload'));
  });

  it('does not apply a remembered hash to a different file that appears later', async () => {
    const { files, catalog } = setup();
    files.put(PATH, { header: qwenLikeHeader(), content: 'one' });
    catalog.rememberHash(PATH, sha256OfText('one'));
    await catalog.list(MODEL);
    files.put(PATH, { header: qwenLikeHeader(), content: 'two', mtimeMs: 5_000 });

    const [entry] = await catalog.list(MODEL);
    await catalog.settled();

    expect((await catalog.list(MODEL))[0]?.sha256).toBe(sha256OfText('two'));
    expect(entry).toBeDefined();
  });
});

describe('trigger words', () => {
  it('shows the file’s own, then the user’s once set, and the file’s again when cleared', async () => {
    const { files, catalog } = setup();
    files.put(`${DESKTOP}\\a.safetensors`, {
      header: qwenLikeHeader({ metadata: { trigger_word: 'inkwash' } }),
      content: 'a',
    });
    const words = async () => (await catalog.list(MODEL))[0]?.triggerWords;

    expect(await words()).toEqual(['inkwash']);
    expect(await catalog.setTriggerWords('A', [' ohwx', 'ohwx,style'])).toEqual({
      name: 'a.safetensors',
      triggerWords: ['ohwx', 'style'],
    });
    expect(await words()).toEqual(['ohwx', 'style']);
    expect(await catalog.setTriggerWords('a', [])).toEqual({
      name: 'a.safetensors',
      triggerWords: ['inkwash'],
    });
    expect(await words()).toEqual(['inkwash']);
  });

  it('refuses a file that is not installed', async () => {
    const { catalog } = setup();

    await expect(catalog.setTriggerWords('nope', ['x'])).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('use cases', () => {
  it('lists for a model by id, and refuses an unknown one', async () => {
    const { files, catalog } = setup();
    files.put(`${DESKTOP}\\a.safetensors`, { header: krea2LikeHeader() });
    const registry = makeAdapterRegistry([makeFakeAdapter(FAKE_LORAS)]);
    const list = makeListLoras({ catalog, manifests: (id) => registry.get(id)?.manifest });

    expect((await list({ model: 'fake-model' }))[0]?.compatibility).toBe('incompatible');
    expect((await list({}))[0]?.compatibility).toBe('unknown');
    await expect(list({ model: 'nope' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('opens the drop folder through the port and says which', async () => {
    const opener = makeRecordingFolderOpener();

    const result = await makeOpenLoraFolder({ opener, dropFolder: DESKTOP })();

    expect(opener.opened).toEqual([DESKTOP]);
    expect(result).toEqual({ path: { win: DESKTOP, wsl: '/mnt/c/Models/loras' } });
  });
});
