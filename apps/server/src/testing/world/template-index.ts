/**
 * The catalog of templates in the test world: a fake PyPI and a fake Hugging Face behind the studio's template door, so
 * «Моделі зображень» can grow the way the real one does, with no network. The door is idle until a preset publishes the index
 * (`diffusion/templates`): the 13 shipped templates, four more that build, and three that do not (a newer engine's class, a gated
 * repo, a repo that is gone). The made-up models of the scene stay beside them.
 */
import { join } from 'node:path';

import { makeEntryStore, makeTemplateIndexSource } from '@onart/infra';
import { makeFakePypi, makeSampleImage } from '@onart/infra/testing';

import { bundledNodeList } from '../../engine-node-list.ts';
import { fakeHub, shippedRelease, withTemplates } from '../template-index.ts';
import { cardRepo } from './diffusion-entries.ts';
import { filler, sha256Of } from './model-files.ts';

import type { TemplateEntry } from '@onart/contracts';
import type { FakeRepo } from '../fake-hf.ts';
import type { TemplateDoor } from '../../template-catalog.ts';
import type { AddedTemplate, HubRepo } from '../template-index.ts';

const GB = 1_000_000_000;

/** A template that builds: its own checkpoint on a repo of the fake hub. */
const built = (name: string, title: string, usage: number, date: string): AddedTemplate => ({
  name,
  title,
  usage,
  date,
  repo: `world-labs/${name.replace(/^image_/, '').replaceAll('_', '-')}`,
  file: `${name.replace(/^image_/, '')}.safetensors`,
});

const ADDED: readonly AddedTemplate[] = [
  built('image_aurora_xl', 'Aurora XL: Text to Image', 40, '2026-10-02'),
  built('image_borealis_turbo', 'Borealis Turbo: Text to Image', 30, '2026-09-14'),
  built('image_cirrus_photo', 'Cirrus Photo: Text to Image', 20, '2026-08-21'),
  built('image_dusk_anime', 'Dusk Anime: Text to Image', 10, '2026-07-05'),
  // a class the pinned engine does not have: «Потрібне оновлення рушія»
  {
    ...built('image_ember_next', 'Ember Next: Text to Image', 8, '2026-10-20'),
    edit: (text) => text.replaceAll('"VAEDecode"', '"EmberNextDecode"'),
  },
  built('image_frost_gated', 'Frost Gated: Text to Image', 6, '2026-06-11'),
  built('image_glow_lost', 'Glow Lost: Text to Image', 4, '2026-05-01'),
];

/** The added template whose checkpoint carries a VAE that writes an alpha channel: the one that offers a transparent background. */
const WITH_ALPHA = 'image_cirrus_photo';

/** The one added file its repo holds, so its model can be installed in the world: a small file standing for the checkpoint. */
const ALPHA_FILE = filler(`${WITH_ALPHA}.safetensors`, 600_000);

const hubRepo = (one: AddedTemplate, index: number, gated: boolean): HubRepo =>
  one.name === WITH_ALPHA
    ? {
        repo: one.repo,
        file: one.file,
        bytes: ALPHA_FILE.length,
        sha256: sha256Of(ALPHA_FILE),
        alpha: true,
      }
    : {
        repo: one.repo,
        file: one.file,
        bytes: (6 + index) * GB,
        sha256: String(index + 1)
          .repeat(64)
          .slice(0, 64),
        ...(gated ? { gated: true } : {}),
      };

/** Every added template's repo, except the one that is gone from Hugging Face. */
const REPOS: readonly HubRepo[] = ADDED.flatMap((one, index) =>
  one.name === 'image_glow_lost' ? [] : [hubRepo(one, index, one.name === 'image_frost_gated')],
);

/** The cards of the templates that build, on the fake Hugging Face (the model's page reads its README and pictures from there). */
export const templateCardRepos = (): Promise<FakeRepo[]> =>
  Promise.all(
    REPOS.filter((one) => one.gated !== true).map(async (one, at) => {
      const card = await cardRepo(
        one.repo,
        ADDED.find((added) => added.repo === one.repo)?.title ?? one.repo,
        2,
        400 + at * 10,
      );
      return one.alpha === true
        ? { ...card, files: { ...card.files, [one.file]: ALPHA_FILE } }
        : card;
    }),
  );

/** The names of the templates whose picture the index does not have (the page falls back to the author's, then the icon). */
const WITHOUT_PICTURE = new Set(['image_glow_lost', 'image_frost_gated']);

/** What the world needs of the made-up index. */
export interface WorldTemplates {
  /** The studio's template door over the fakes: the catalog starts empty and refreshes from them. */
  readonly door: TemplateDoor;
  /** Publishes the made-up index on the fake PyPI. */
  publish(): void;
  /** Moves the catalog's clock on, so its store is stale and the next read refreshes it. */
  advance(ms: number): void;
}

/** Makes the world's door; its wheels and entries live under `dataDir`. `seed` is what the catalog starts from before its first refresh (none: it starts empty). */
export function worldTemplates(
  dataDir: string,
  seed: readonly TemplateEntry[] = [],
): WorldTemplates {
  const pypi = makeFakePypi();
  const hub = fakeHub(REPOS);
  let skew = 0;
  return {
    door: {
      source: makeTemplateIndexSource({
        fetch: pypi.fetch,
        dir: join(dataDir, 'cache', 'templates'),
      }),
      lookup: hub.lookup,
      search: hub.search,
      header: hub.header,
      store: makeEntryStore({ dir: join(dataDir, 'catalog', 'templates') }),
      thumb: async (name) =>
        WITHOUT_PICTURE.has(name)
          ? undefined
          : await makeSampleImage({
              format: 'webp',
              width: 512,
              height: 512,
              seed:
                60 +
                (Array.from(name, (char) => char.charCodeAt(0)).reduce(
                  (sum, code) => sum + code,
                  0,
                ) %
                  160),
            }),
      fixture: bundledNodeList,
      seed,
      now: () => Date.now() + skew,
    },
    publish: () => {
      pypi.publish(withTemplates(shippedRelease('0.12.0'), '0.12.0', ADDED));
    },
    advance: (ms) => {
      skew += ms;
    },
  };
}
