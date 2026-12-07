import { describe, expect, it } from 'vitest';

import { civitaiModel } from '../testing/index.ts';
import { civitaiRepoOf } from './civitai.ts';

import type { CivitaiModelRaw, CivitaiVersionRaw } from './civitai.ts';

const BASE = 'SDXL 1.0';

/** The first version of a test model, with fields replaced. */
const versionOf = (
  model: CivitaiModelRaw,
  overrides: Partial<CivitaiVersionRaw>,
): CivitaiVersionRaw => {
  const [first] = model.versions;
  if (first === undefined) {
    throw new Error('a test model has a version');
  }
  return { ...first, ...overrides };
};

describe('a Civitai model as a hub repo', () => {
  it('offers the primary safetensors of each version, pinned by its lower-case SHA256 and its size', () => {
    const model = civitaiModel(7, BASE);
    const repo = civitaiRepoOf(model);

    expect(repo?.id).toBe('civitai/7');
    expect(repo?.siblings).toEqual([
      {
        path: '70/model_7.safetensors',
        bytes: 1024 * 1024,
        sha256: model.versions[0]?.files[0]?.sha256?.toLowerCase(),
        base: BASE,
      },
    ]);
    expect(repo?.sha).toBe(repo?.siblings[0]?.sha256?.slice(0, 40));
  });

  it('takes the trained words of the versions it offers as the card words, once each', () => {
    const model = civitaiModel(8, BASE);
    const second = versionOf(model, { id: 81, trainedWords: ['trigger two', 'trigger three'] });
    const repo = civitaiRepoOf({ ...model, versions: [...model.versions, second] });

    expect(repo?.instancePrompt).toBe('trigger one, trigger two, trigger three');
  });

  it('leaves out a version in early access and a file with no hash, size or safetensors name', () => {
    const model = civitaiModel(9, BASE);
    const file = model.versions[0]?.files[0];
    if (file === undefined) {
      throw new Error('a test model has a file');
    }
    const early = versionOf(model, { id: 91, earlyAccess: true });
    const unhashed = versionOf(model, { id: 92, files: [{ ...file, sha256: undefined }] });
    const pickled = versionOf(model, { id: 93, files: [{ ...file, name: 'm.ckpt' }] });
    const empty = versionOf(model, { id: 94, files: [{ ...file, sizeKB: 0 }] });

    expect(
      civitaiRepoOf({ ...model, versions: [early, unhashed, pickled, empty] }),
    ).toBeUndefined();
  });

  it('saves a file under a name Windows takes', () => {
    const model = civitaiModel(10, BASE);
    const file = model.versions[0]?.files[0];
    if (file === undefined) {
      throw new Error('a test model has a file');
    }
    const version = versionOf(model, { files: [{ ...file, name: 'my lora (v1) #2.safetensors' }] });

    expect(civitaiRepoOf({ ...model, versions: [version] })?.siblings[0]?.path).toBe(
      '100/my_lora__v1___2.safetensors',
    );
  });

  it('keeps an adult picture only for a model Civitai marks adult', () => {
    const model = civitaiModel(11, BASE);
    const adult = { url: 'https://image.civitai.com/x/11/a.jpeg', nsfwLevel: 8 };
    const plain = versionOf(model, { images: [adult, ...(model.versions[0]?.images ?? [])] });

    expect(civitaiRepoOf({ ...model, versions: [plain] })?.widget.map((one) => one.image)).toEqual([
      'https://image.civitai.com/x/11/original=true/a.jpeg',
    ]);
    const marked = civitaiRepoOf({ ...model, nsfw: true, versions: [plain] });
    expect(marked?.widget).toHaveLength(2);
    expect(marked?.tags).toContain('nsfw');
  });

  it('keeps a picture with no browsing level only for a model Civitai marks adult', () => {
    const model = civitaiModel(14, BASE);
    const unrated = { url: 'https://image.civitai.com/x/14/u.jpeg' };
    const plain = versionOf(model, { images: [unrated] });

    expect(civitaiRepoOf({ ...model, versions: [plain] })?.widget).toEqual([]);
    expect(civitaiRepoOf({ ...model, nsfw: true, versions: [plain] })?.widget).toHaveLength(1);
  });

  it.each([
    [['Sell', 'Image'], 'civitai-sell'],
    [['Image', 'Rent'], 'civitai-use'],
    [[], 'civitai-none'],
  ] as const)('reads the licence of the commercial uses %j', (commercial, license) => {
    expect(civitaiRepoOf(civitaiModel(12, BASE, { commercial }))?.license).toBe(license);
  });

  it('names no licence when the answer has no commercial field', () => {
    const model = civitaiModel(13, BASE, { commercial: undefined });

    expect(civitaiRepoOf(model)?.license).toBeUndefined();
  });
});
