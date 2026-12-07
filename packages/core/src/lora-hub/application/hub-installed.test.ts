import { describe, expect, it } from 'vitest';

import {
  FITTING_HEADER,
  HUB_MODEL,
  HUB_ROOT,
  OTHER_HEADER,
  fakeSha,
  makeHubWorld,
  qwenLikeHeader,
} from '../../testing/index.ts';

import type { Facet } from '@onart/contracts';

type World = ReturnType<typeof makeHubWorld>;

/** Puts a repo's detail and headers in the cache, as the filler would have, so its row knows its files. */
const warm = async (world: World, id: string): Promise<void> => {
  const repo = world.client.content.repos[id];
  if (repo === undefined) {
    throw new Error(`no repo ${id}`);
  }
  await world.cache.putRepo(id, { at: world.clock.now().getTime(), data: { repo } });
  world.listChanged();
};

/** A file of the user's own in the LoRA folder: no origin, so the hub cannot know it. */
const dropIn = (
  world: World,
  name: string,
  header: unknown = FITTING_HEADER,
  size = 5_000,
): void => {
  world.files.put(`${HUB_ROOT}\\loras\\${name}`, { header, content: name, sizeBytes: size });
};

const ids = async (world: World, extra: object = {}): Promise<string[]> =>
  (await world.list({ model: HUB_MODEL, ...extra })).items.map((item) => item.repo).toSorted();

const counts = (facets: Facet[], field: string): [string, number][] =>
  (facets.find((facet) => facet.field === field)?.values ?? []).map((v) => [v.value, v.count]);

describe('loras.hubList: installed and the files the hub does not know', () => {
  it('keeps only the repos with a file on this PC under `installed`', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'a/have' });
    world.seed({ id: 'a/lack' });
    await world.list({ model: HUB_MODEL });
    await warm(world, 'a/have');
    await warm(world, 'a/lack');
    world.install('byhash.safetensors', fakeSha('a/have/lora.safetensors'));

    expect(await ids(world)).toEqual(['a/have', 'a/lack']);
    expect(await ids(world, { installed: true })).toEqual(['a/have']);
  });

  it('shows a LoRA the hub does not know as a row built from its file, in both views', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'a/lack' });
    dropIn(
      world,
      'my-style.safetensors',
      qwenLikeHeader({ metadata: { ss_base_model_version: 'qwen_image_2' } }),
    );

    for (const installed of [false, true]) {
      const page = await world.list({ model: HUB_MODEL, installed });
      const row = page.items.find((item) => item.local !== undefined);
      expect(row, `installed ${String(installed)}`).toMatchObject({
        repo: 'local/my-style.safetensors',
        author: 'local',
        name: 'my-style',
        installed: true,
        fileCount: 1,
        local: {
          name: 'my-style.safetensors',
          sizeBytes: 5_000,
          compatibility: 'compatible',
          triggerWords: [],
          base: 'qwen_image_2',
        },
      });
      expect(row).not.toHaveProperty('files');
    }
    expect(await ids(world, { installed: true })).toEqual(['local/my-style.safetensors']);
  });

  it('shows a file whose repo the list lacks, but not a hand copy of a hub file or a downloaded file whose repo is listed', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'a/listed' });
    world.seed({ id: 'a/copied' });
    await world.list({ model: HUB_MODEL });
    await warm(world, 'a/listed');
    await warm(world, 'a/copied');
    // downloaded from a listed repo
    world.install('hf\\a\\listed\\lora.safetensors', fakeSha('a/listed/lora.safetensors'));
    world.origins.put({
      sha256: fakeSha('a/listed/lora.safetensors'),
      repo: 'a/listed',
      revision: 'c'.repeat(40),
      path: 'lora.safetensors',
      label: 'listed',
      triggerWords: [],
      triggerSource: null,
      nsfw: false,
      kind: 'image',
      downloadedAt: 1,
    });
    // the same bytes as a hub file, dropped in by hand
    world.install('copy.safetensors', fakeSha('a/copied/lora.safetensors'));
    // downloaded once from a repo this model's list does not hold
    world.install('hf\\gone\\repo\\lora.safetensors', fakeSha('gone'));
    world.origins.put({
      sha256: fakeSha('gone'),
      repo: 'gone/repo',
      revision: 'c'.repeat(40),
      path: 'lora.safetensors',
      label: 'repo',
      triggerWords: [],
      triggerSource: null,
      nsfw: false,
      kind: 'image',
      downloadedAt: 1,
    });
    await world.catalog.list();
    await world.catalog.settled();

    expect(await ids(world, { installed: true })).toEqual([
      'a/copied',
      'a/listed',
      'local/hf_gone_repo_lora.safetensors',
    ]);
  });

  it('gives each of two own files whose names read alike as an id a key of its own', async () => {
    const world = makeHubWorld();
    dropIn(world, 'my style.safetensors');
    dropIn(world, 'my_style.safetensors');

    expect(await ids(world)).toEqual([
      'local/my_style.safetensors',
      'local/my_style.safetensors-2',
    ]);
  });

  it('hides an own file the header says is for another model until «any» is chosen, and finds files by author and base', async () => {
    const world = makeHubWorld();
    dropIn(world, 'fits.safetensors', FITTING_HEADER);
    dropIn(world, 'other.safetensors', OTHER_HEADER);
    dropIn(
      world,
      'tagged.safetensors',
      qwenLikeHeader({ metadata: { 'modelspec.architecture': 'qwen_image_2' } }),
    );

    expect(await ids(world)).toEqual(['local/fits.safetensors', 'local/tagged.safetensors']);
    expect(await ids(world, { filters: { compat: 'any' } })).toHaveLength(3);
    expect(await ids(world, { filters: { author: ['local'] } })).toHaveLength(2);
    expect(await ids(world, { filters: { base: ['qwen_image_2'] } })).toEqual([
      'local/tagged.safetensors',
    ]);
  });

  it('counts the facets over the installed rows only, local ones included', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'ann/lack', listed: { license: 'mit' } });
    dropIn(world, 'mine.safetensors');

    const everything = await world.facets({ model: HUB_MODEL });
    expect(counts(everything, 'author')).toEqual([
      ['ann', 1],
      ['local', 1],
    ]);
    const installed = await world.facets({ model: HUB_MODEL, installed: true });
    expect(counts(installed, 'author')).toEqual([['local', 1]]);
    expect(counts(installed, 'license')).toEqual([]);
  });
});
