import { HelperListInputSchema, NOBG_ARCHITECTURE } from '@onart/contracts';

import { makeThumbIndex } from '../../hub/index.ts';
import { fakeCommit, fakeSha, listedRepoOf } from '../../hub/testing/index.ts';
import { makeFixedClock } from '../../system/testing/index.ts';
import { makeHelperCatalog } from '../application/catalog.ts';
import { makeHelperSources } from '../application/list-sources.ts';
import { makePlanHelperDownload } from '../application/plan-download.ts';
import {
  makeFakeHelperFolders,
  makeFakeHelperHub,
  makeFakeHelperWeb,
  makeMemoryHelperCache,
  makeMemoryHelperOrigins,
} from './index.ts';

import type { KeySet } from '../../hub/index.ts';
import type { FitModel } from '../domain/decoders.ts';
import type { HelperEntry, LocalHelperFile } from '../domain/entry.ts';
import type { OpenModelRaw } from '../domain/sources.ts';
import type { HelperRunner, HelpersSettings } from '@onart/contracts';

// The helper catalog over fakes, for the tests of the catalog and of the download plan: the sources are the real ones, so the cache and
// the merge are in the test.

export const REMACRI = fakeSha('remacri');
export const GOOD_URL = 'https://github.com/o/r/releases/download/v1/4x_Good.pth';
const CLEAN_URL = 'https://github.com/o/r/releases/download/v1/1x_Clean.pth';
export const TREE_COMMIT = fakeCommit('tree');
export const BLOB = 'c'.repeat(40);
export const PAIR_BEFORE = 'https://imgsli.com/i/lr.jpg';
export const PAIR_AFTER = 'https://imgsli.com/i/sr.jpg';

/** A nobg cut-out of the seed: a repo's file under `hf/<owner>/<repo>/`, whose runner its architecture decides. */
export const NOBG_FILE = 'hf/o/nobg/model.safetensors';
export const NOBG_SHA = fakeSha('nobg');

/** The other cut-out of the seed: advised and pickable, never the kind's default. */
export const INSPYRENET_FILE = 'ckpt_base.pth';
export const INSPYRENET_SHA = fakeSha('inspyrenet');

/** A SeedVR2 pair of the seed: two models of the runner `seedvr2`, each with the one VAE they share. */
export const SEEDVR2_3B = 'seedvr2_3b.safetensors';
export const SEEDVR2_7B = 'seedvr2_7b.safetensors';
export const SEEDVR2_VAE = 'seedvr2_vae.safetensors';
export const SEEDVR2_BYTES = { model3b: 300, model7b: 700, vae: 50 } as const;

/** A SeedVR2 entry of `file`: pinned by a size and a hash of its own, with the shared VAE as its companion. */
const seedvr2 = (file: string, name: string, bytes: number, advised: boolean): HelperEntry => ({
  kind: 'upscaler',
  file,
  runner: 'seedvr2',
  name,
  source: 'seed',
  license: 'Apache-2.0',
  tags: [],
  bytes,
  sha256: fakeSha(file),
  ...(advised ? { advised: true as const } : {}),
  fetch: {
    url: `https://huggingface.co/o/seedvr2/resolve/${fakeCommit('seedvr2')}/diffusion_models/${file}`,
    bytes,
    sha256: fakeSha(file),
  },
  companions: [
    {
      role: 'vae',
      file: SEEDVR2_VAE,
      bytes: SEEDVR2_BYTES.vae,
      sha256: fakeSha(SEEDVR2_VAE),
      fetch: {
        url: `https://huggingface.co/o/seedvr2/resolve/${fakeCommit('seedvr2')}/vae/${SEEDVR2_VAE}`,
        bytes: SEEDVR2_BYTES.vae,
        sha256: fakeSha(SEEDVR2_VAE),
      },
    },
  ],
});

/** The SeedVR2 pair, for a world that lists it beside the seed. */
const SEEDVR2_SEED: readonly HelperEntry[] = [
  seedvr2(SEEDVR2_3B, 'SeedVR2 3B', SEEDVR2_BYTES.model3b, true),
  seedvr2(SEEDVR2_7B, 'SeedVR2 7B', SEEDVR2_BYTES.model7b, false),
];

const seed: HelperEntry[] = [
  {
    kind: 'upscaler',
    file: '4x_Remacri.pth',
    name: 'Remacri',
    source: 'seed',
    page: 'https://openmodeldb.info/models/4x-Remacri',
    tags: [],
    bytes: 100,
    sha256: REMACRI,
    crown: true,
    fetch: {
      url: 'https://github.com/o/r/releases/download/v1/4x_Remacri.pth',
      bytes: 100,
      sha256: REMACRI,
    },
  },
  {
    kind: 'cutout',
    file: NOBG_FILE,
    name: 'FeyNobg',
    source: 'seed',
    license: 'Apache-2.0',
    architecture: NOBG_ARCHITECTURE,
    tags: [],
    bytes: 1000,
    sha256: NOBG_SHA,
    crown: true,
    fetch: {
      url: `https://huggingface.co/o/nobg/resolve/${fakeCommit('nobg')}/model.safetensors`,
      bytes: 1000,
      sha256: NOBG_SHA,
    },
  },
  {
    kind: 'cutout',
    file: INSPYRENET_FILE,
    name: 'InSPyReNet base',
    source: 'seed',
    tags: [],
    bytes: 400,
    sha256: INSPYRENET_SHA,
    advised: true,
    fetch: {
      url: 'https://github.com/o/r/releases/download/v1/ckpt_base.pth',
      bytes: 400,
      sha256: INSPYRENET_SHA,
    },
  },
];

const models: OpenModelRaw[] = [
  {
    id: '4x-Good',
    name: '4x Good',
    license: 'MIT',
    tags: [],
    scale: 4,
    pictures: [
      { after: 'https://imgsli.com/i/single.jpg' },
      { before: PAIR_BEFORE, after: PAIR_AFTER, caption: 'Test case' },
    ],
    resources: [
      { platform: 'pytorch', type: 'pth', bytes: 500, sha256: fakeSha('good'), urls: [GOOD_URL] },
    ],
  },
  {
    id: '1x-Clean',
    name: '1x Clean',
    license: 'MIT',
    tags: ['restoration', 'jpeg'],
    scale: 1,
    resources: [
      { platform: 'pytorch', type: 'pth', bytes: 300, sha256: fakeSha('clean'), urls: [CLEAN_URL] },
    ],
  },
  {
    id: '4x-Former',
    name: '4x Former',
    architecture: 'srformer',
    tags: [],
    resources: [
      {
        platform: 'pytorch',
        type: 'pth',
        bytes: 700,
        sha256: fakeSha('former'),
        urls: [GOOD_URL.replace('Good', 'Former')],
      },
    ],
  },
];

/** A local file of the upscaler folder, in a writable root unless `overrides` say otherwise. */
export const local = (file: string, overrides: Partial<LocalHelperFile> = {}): LocalHelperFile => ({
  kind: 'upscaler',
  file,
  root: 'E:\\Models',
  readOnly: false,
  bytes: 1,
  ...overrides,
});

/** The fake hosts behind the sources: OpenModelDB's list and GitHub's decoder tree, and Hugging Face's repos. */
function fakeLists() {
  const web = makeFakeHelperWeb(models, {
    repo: 'madebyollin/taesd',
    commit: TREE_COMMIT,
    files: [
      { path: 'taesd_decoder.pth', bytes: 99, blob: BLOB },
      { path: 'taesdxl_decoder.pth', bytes: 99, blob: BLOB },
      { path: 'taef1_decoder.pth', bytes: 99, blob: BLOB },
    ],
  });
  const hub = makeFakeHelperHub({
    repos: {
      'lightx2v/Autoencoders': listedRepoOf('lightx2v/Autoencoders', { sha: fakeCommit('light') }),
      'Comfy-Org/BiRefNet': listedRepoOf('Comfy-Org/BiRefNet', { siblings: [] }),
      'o/closed': listedRepoOf('o/closed', {
        gated: true,
        sha: fakeCommit('closed'),
        siblings: [{ path: 'x4.pth', bytes: 40, sha256: fakeSha('x4') }],
      }),
      'o/spandrel': listedRepoOf('o/spandrel', {
        sha: fakeCommit('spandrel'),
        siblings: [
          { path: 'x2.pth', bytes: 40, sha256: fakeSha('x2') },
          { path: 'x3.pth', bytes: 40, blobId: 'd'.repeat(40) },
          { path: 'bad name.pth', bytes: 40, sha256: fakeSha('bad') },
        ],
      }),
    },
    listed: [
      listedRepoOf('o/spandrel', {
        siblings: [{ path: 'x2.pth' }, { path: 'x3.pth' }, { path: 'bad name.pth' }],
      }),
      listedRepoOf('o/closed', { gated: true, siblings: [{ path: 'x4.pth' }] }),
    ],
  });
  return { web, hub };
}

/** What a world varies: the picks, the installed models, whether a token is stored, what the engine runs and the entries the seed lists beside its own. */
interface WorldOptions {
  picks?: HelpersSettings | undefined;
  installed?: FitModel[] | undefined;
  keySet?: KeySet | undefined;
  engineRuns?: ((runner: HelperRunner) => boolean) | undefined;
  extraSeed?: readonly HelperEntry[];
  /** The pause after a failed list and between two refreshes behind answers (a minute by default). */
  retryMs?: number;
}

/** A catalog over fakes: the sources are the real ones, so the cache and the merge are in the test. */
export const world = (
  picks?: HelpersSettings,
  installed?: FitModel[],
  keySet?: KeySet,
  engineRuns?: (runner: HelperRunner) => boolean,
) => makeWorld({ picks, installed, keySet, engineRuns });

/** The same catalog with the SeedVR2 pair listed in its seed. */
export const severalFilesWorld = () => makeWorld({ extraSeed: SEEDVR2_SEED });

/** The same catalog whose failed lists and refreshes wait a second, not a minute. */
export const quickRetryWorld = () => makeWorld({ retryMs: 1000 });

function makeWorld({
  picks = { degrid: 'auto' },
  installed = [],
  keySet,
  engineRuns,
  extraSeed = [],
  retryMs,
}: WorldOptions) {
  const folders = makeFakeHelperFolders();
  const origins = makeMemoryHelperOrigins();
  const cache = makeMemoryHelperCache();
  const { web, hub } = fakeLists();
  const thumbs = makeThumbIndex();
  const queue = new Map<string, { state: 'queued' }>();
  const clock = makeFixedClock('2026-01-01T00:00:00Z');
  const real = makeHelperSources({ hub, web, cache, clock, retryMs });
  /** How many refreshes the catalog started (a refresh is a `load`; an answer from the cache is a `loadCached`). */
  const started = { refreshes: 0 };
  const sources = {
    ...real,
    load: () => {
      started.refreshes += 1;
      return real.load();
    },
  };
  const waiters: (() => void)[] = [];
  /** Resolves when the next refresh behind an answer has brought newer lists. */
  const nextRefresh = () =>
    new Promise<void>((resolve) => {
      waiters.push(resolve);
    });
  const catalog = makeHelperCatalog({
    sources,
    seed: [...seed, ...extraSeed],
    folders,
    thumbs,
    origins,
    queued: (id) => queue.get(id),
    picks: () => picks,
    models: () => Promise.resolve(installed),
    clock,
    keySet,
    engineRuns,
    refreshPauseMs: retryMs,
    onRefreshed: () => {
      for (const resolve of waiters.splice(0)) {
        resolve();
      }
    },
  });
  const roots = () => [{ path: 'E:\\Models', readOnly: false }];
  const plan = makePlanHelperDownload({
    catalog,
    hub,
    folders,
    roots,
    ...(keySet === undefined ? {} : { keySet }),
  });
  return {
    catalog,
    folders,
    origins,
    cache,
    web,
    hub,
    plan,
    queue,
    clock,
    started,
    nextRefresh,
    thumbs,
  };
}

/** A list query with these filters, for the whole list or the installed rows. */
export const page = (filters: Record<string, string[]>, installed = false) =>
  HelperListInputSchema.parse({ filters, installed, limit: 50 });
