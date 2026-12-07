import { ManifestSchema } from '@onart/contracts';

import {
  fakeCommit,
  fakeSha,
  found,
  makeFakeRepoClient,
  makeHubTime,
  makeMemoryHubCache,
} from '../../hub/testing/index.ts';
import { readLocalHeader } from '../../template-catalog/index.ts';
import { makeDiffusionHub } from '../application/hub.ts';
import { catalogManifest } from './index.ts';

import type { DiffusionHub, DiffusionHubDeps } from '../application/hub.ts';
import type { DiffusionHubClient } from '../application/hub-ports.ts';
import type { MemoryBudget } from '../domain/catalog-row.ts';
import type { FakeCalls } from '../../hub/testing/index.ts';
import type { HubRepoRaw, HubSiblingRaw } from '../../hub/index.ts';
import type { FamilyContext } from '../../template-catalog/index.ts';
import type { FileSignature, LocalRead, TemplateEntry } from '@onart/contracts';

// Fakes of the Hugging Face door of «Моделі зображень»: made-up families (entries read from synthetic headers), repos with
// files and headers, and a scripted client; everything answers from tables, nothing touches the network.

const GIB = 1024 ** 3;

/** A safetensors header of tensors named by `shapes`, as a file's first bytes parse to. */
const headerOf = (shapes: Readonly<Record<string, readonly number[]>>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(shapes).map(([key, shape]) => [
      key,
      { dtype: 'F16', shape, data_offsets: [0, 0] },
    ]),
  );

/** The keys of the diffusion part of a UNet-like family named `name`, enough of them for the engine's prefix rule. */
const unetKeys = (name: string): Record<string, readonly number[]> =>
  Object.fromEntries(
    [1, 2, 3, 4, 5, 6].map((at) => [`model.diffusion_model.${name}${String(at)}.weight`, [2, at]]),
  );

/** The headers the fakes' files carry, by what each is. */
const SHAPES = {
  /** A whole SDXL-like checkpoint: the UNet, a VAE and the encoders. */
  sdxl: {
    ...unetKeys('sdxl'),
    'first_stage_model.w': [1],
    'conditioner.embedders.0.w': [1],
  },
  /** A whole checkpoint of no family the entries know: the generic graph runs it. */
  stranger: {
    ...unetKeys('stranger'),
    'first_stage_model.w': [1],
    'cond_stage_model.w': [1],
  },
  /** A bare FLUX-like diffusion file. */
  flux: { 'double_blocks.0.img_attn.qkv.weight': [9216, 3072], 'img_in.weight': [3072, 64] },
  /** A bare file of a family the studio has no entry for (it can only be chosen). */
  unknown: { 'mystery.blocks.0.weight': [8, 8], 'mystery.out.weight': [8, 8] },
  /** A bare file of a family whose template waits for the engine. */
  waiting: { 'waiting.blocks.0.weight': [4, 4], 'waiting.out.weight': [4, 4] },
  /** A bare-shaped file whose signature a checkpoint entry names (a model that runs in `checkpoints` whatever its shape). */
  o1: { 'o1.blocks.0.weight': [5, 5], 'o1.out.weight': [5, 5] },
  encoder: {
    'encoder.block.0.layer.0.SelfAttention.q.weight': [4096, 4096],
    'shared.weight': [32128, 4096],
  },
  controlnet: {
    'controlnet_blocks.0.weight': [3072, 3072],
    'double_blocks.0.img_attn.qkv.weight': [9216, 3072],
  },
  torchao: {
    'double_blocks.0.img_attn.qkv._weight_qdata': [9216, 3072],
    'img_in.weight': [3072, 64],
  },
} as const satisfies Record<string, Record<string, readonly number[]>>;

/** What a header made of `shapes` says of its file, as the loader reads it. */
export const readOf = (shapes: keyof typeof SHAPES): LocalRead =>
  readLocalHeader(headerOf(SHAPES[shapes]));

const signatureOf = (shapes: keyof typeof SHAPES): FileSignature => {
  const { signature } = readOf(shapes);
  if (signature === undefined) {
    throw new Error(`the fake header ${shapes} has no signature`);
  }
  return signature;
};

/** An entry of a made-up family: `checkpoints` holds a whole file in one role; `diffusion_models` a bare file with an encoder and a VAE of its own. */
function entryOf(input: {
  id: string;
  shapes: keyof typeof SHAPES;
  folder: 'checkpoints' | 'diffusion_models';
  rank: number;
  license?: 'yes' | 'no';
}): TemplateEntry {
  const base = catalogManifest({
    id: input.id,
    label: input.id.toUpperCase(),
    rank: input.rank,
    variants: [{ id: 'main', mib: input.folder === 'checkpoints' ? 6 * 1024 : 11 * 1024 }],
    ...(input.folder === 'checkpoints' ? { encoderMib: 0, vaeMib: 0 } : {}),
    commercial: input.license ?? 'yes',
  });
  const whole = input.folder === 'checkpoints';
  const sources = whole
    ? { checkpoint: { ...base.sources?.diffusion, folder: 'checkpoints' } }
    : base.sources;
  const manifest = ManifestSchema.parse({
    ...base,
    sources,
    catalog: {
      ...base.catalog,
      signature: signatureOf(input.shapes),
      ...(whole ? { roles: { checkpoint: 'checkpoint' } } : {}),
    },
  });
  const files = Object.fromEntries(
    Object.keys(manifest.sources ?? {}).map((role) => [role, { node: '1', input: role }]),
  );
  return {
    manifest,
    graph: {},
    bindings: { output: '9', size: [], files, model: { node: '1', output: 0 } },
    graphSha256: 'c'.repeat(64),
  } as unknown as TemplateEntry;
}

/** The generic checkpoint graph: the one a whole checkpoint of no family runs on. */
const GENERIC = entryOf({ id: 'generic', shapes: 'stranger', folder: 'checkpoints', rank: 0 });

/**
 * The families the fakes judge files against: a checkpoint family (`sdxl`), a bare one with its own encoder and VAE (`flux`, FLUX-like, non-commercial), a
 * checkpoint family that a bare-shaped file also runs on (`o1`), and one whose template waits for the engine (`waiting`).
 */
export const fakeFamily = (): FamilyContext => ({
  entries: [
    entryOf({ id: 'sdxl', shapes: 'sdxl', folder: 'checkpoints', rank: 40 }),
    entryOf({ id: 'flux', shapes: 'flux', folder: 'diffusion_models', rank: 20, license: 'no' }),
    entryOf({ id: 'o1', shapes: 'o1', folder: 'checkpoints', rank: 50 }),
  ],
  generic: GENERIC,
  chosen: undefined,
  waiting: [signatureOf('waiting')],
});

/** The commit every fake repo sits at. */
const HUB_COMMIT = fakeCommit('diffusion-hub');

/** A file of a fake repo: its path, its size in GiB and the header it carries. */
export interface FakeFile {
  readonly path: string;
  readonly gib: number;
  /** The header the file carries; absent for a file nobody opens (a picture, a README). */
  readonly shapes?: keyof typeof SHAPES;
}

/** A repo as the list names it and as its detail answers: tags, owner, files with sizes and hashes. */
export interface FakeRepo {
  readonly id: string;
  readonly downloads?: number;
  readonly tags?: readonly string[];
  readonly license?: string;
  readonly gated?: boolean;
  readonly files: readonly FakeFile[];
}

const sibling = (id: string, file: FakeFile): HubSiblingRaw => ({
  path: file.path,
  bytes: Math.round(file.gib * GIB),
  sha256: fakeSha(`${id}/${file.path}`),
});

/** The repo of a list call: the card and the file names, no sizes or hashes (as the Hub's list gives it). */
const listedOf = (repo: FakeRepo): HubRepoRaw => ({
  id: repo.id,
  author: repo.id.split('/')[0] ?? 'owner',
  likes: 7,
  downloads: repo.downloads ?? 100,
  createdAt: '2026-01-02T03:04:05.000Z',
  tags: repo.tags ?? ['text-to-image'],
  gated: repo.gated ?? false,
  ...(repo.license === undefined ? {} : { license: repo.license }),
  widget: [],
  siblings: repo.files.map((file) => ({ path: file.path })),
});

/** The repo of the detail call: the same, with the commit and every file's size and hash. */
export const detailOf = (repo: FakeRepo): HubRepoRaw => ({
  ...listedOf(repo),
  sha: HUB_COMMIT,
  siblings: repo.files.map((file) => sibling(repo.id, file)),
});

/** What the scripted client answers. */
interface FakeDiffusionContent {
  /** The repos of the studio's lists and searches, by the list's key: a tag (`text-to-image`, `base_model:finetune:<repo>`) or `search:<text>`. */
  lists: Record<string, readonly FakeRepo[]>;
  /** Every repo the detail call knows. */
  repos: Record<string, FakeRepo>;
  /** README text by repo id. */
  readmes: Record<string, string>;
}

/** A scripted client for the Hugging Face door: lists, details, headers and READMEs from tables, every call logged. */
type FakeDiffusionClient = DiffusionHubClient &
  FakeCalls & { readonly content: FakeDiffusionContent };

/** Builds the scripted client; a call for something outside its tables fails like a missing page. */
function makeFakeDiffusionClient(): FakeDiffusionClient {
  const content: FakeDiffusionContent = { lists: {}, repos: {}, readmes: {} };
  const detail = (id: string): HubRepoRaw => detailOf(found(content.repos[id], id));
  // `repo` is answered below from `content.repos`; the base brings the call log, the holds and the README table
  const base = makeFakeRepoClient<HubRepoRaw>({ repos: {}, readmes: content.readmes });
  return {
    ...base,
    content,
    repo: (id, signal) => base.run({ kind: 'repo', label: `repo:${id}`, signal }, () => detail(id)),
    listModels: (query, signal) => {
      const key = query.search === undefined ? (query.filter ?? '') : `search:${query.search}`;
      return base.run({ kind: 'list', label: `list:${key}`, signal }, () => ({
        repos: (content.lists[key] ?? []).map(listedOf),
      }));
    },
    header: (id, _revision, path, signal) =>
      base.run({ kind: 'header', label: `header:${id}/${path}`, signal }, () => {
        const file = found(
          content.repos[id]?.files.find((one) => one.path === path),
          `${id}/${path}`,
        );
        return headerOf(SHAPES[found(file.shapes, `${id}/${path} has no header`)]);
      }),
    // the port's call has six arguments; one rest tuple keeps the function within the parameter limit
    rangeBytes: (...call: Parameters<DiffusionHubClient['rangeBytes']>) => {
      const [id, , path, , , signal] = call;
      return base.run(
        { kind: 'range', label: `range:${id}/${path}`, signal },
        () => new Uint8Array(),
      );
    },
  };
}

/** The PC the rows are judged for: a 24 GB GPU and 64 GB of RAM. */
export const BUDGET: MemoryBudget = { gpuTotalMb: 24_576, ramTotalMb: 65_536 };

/** The Hugging Face door over the scripted client, an in-memory cache and a fixed clock with manual timers. */
export function makeFakeDiffusionHub(options: { keyStored?: boolean; signal?: AbortSignal } = {}) {
  const client = makeFakeDiffusionClient();
  const cache = makeMemoryHubCache<HubRepoRaw, LocalRead>();
  const time = makeHubTime('2026-11-16T10:00:00.000Z');
  const announced: string[] = [];
  const family = fakeFamily();
  const deps: DiffusionHubDeps = {
    client,
    cache,
    clock: time.clock,
    timers: time.timers,
    family: () => family,
    keySet: () => options.keyStored === true,
    signal: options.signal,
    changed: () => {
      announced.push('changed');
    },
  };
  const hub: DiffusionHub = makeDiffusionHub(deps);
  /** Makes a repo known to the detail call and names it in the lists (`text-to-image`, a base's tag, `search:<text>`). */
  const seed = (repo: FakeRepo, ...lists: string[]): void => {
    client.content.repos[repo.id] = repo;
    for (const key of lists) {
      client.content.lists[key] = [...(client.content.lists[key] ?? []), repo];
    }
  };
  return { hub, client, cache, time, announced, family, seed };
}
