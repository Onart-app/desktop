import { LOCAL_READ_REV, ManifestSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { reasonOf } from '../domain/cause.ts';
import { readLocalHeader } from '../domain/local-file.ts';
import { makeLocalModels } from './local-models.ts';

import type { HubInstall, StoredLocalFile, TemplateEntry } from '@onart/contracts';
import type { FoundLocalFile, LocalModelFiles, LocalModelStore } from './ports.ts';

const hex = (text: string): string =>
  Array.from(text, (char) => char.charCodeAt(0).toString(16).padStart(2, '0'))
    .join('')
    .padEnd(64, '0');

/** A generic checkpoint graph, as the service reads it: one role, no graph to look at. */
const GENERIC = {
  manifest: ManifestSchema.parse({
    id: 'generic',
    version: '1.0.0',
    label: 'Generic',
    engine: 'comfy',
    license: { name: 'MIT', commercial: 'yes' },
    modes: { t2i: { label: 'Text' } },
    features: { negative: true, transparent: false, seed: true },
    defaults: { steps: 25, cfg: 7 },
    profiles: {
      sketch: { label: 'S', longSide: 512, steps: 10 },
      standard: { label: 'M', longSide: 1024, steps: 20 },
      detail: { label: 'L', longSide: 1536, steps: 30 },
    },
    sources: {
      checkpoint: {
        folder: 'checkpoints',
        default: 'a',
        variants: [
          {
            id: 'a',
            label: 'A',
            url: `https://huggingface.co/acme/m/resolve/${'a'.repeat(40)}/known.safetensors`,
            bytes: 100,
            sha256: 'b'.repeat(64),
            origin: 'official',
          },
        ],
      },
    },
    catalog: {
      source: 'adapter',
      maker: 'Acme',
      description: 'x',
      rank: 1,
      defaultsSource: 'template',
      roles: { checkpoint: 'checkpoint' },
    },
  }),
  graph: {},
  bindings: {
    output: '9',
    size: [],
    files: { checkpoint: { node: '1', input: 'ckpt' } },
    model: { node: '1', output: 0 },
  },
  graphSha256: 'c'.repeat(64),
} as unknown as TemplateEntry;

const whole = (extra: Record<string, unknown> = {}) => ({
  ...Object.fromEntries(
    [1, 2, 3, 4, 5, 6].map((at) => [
      `model.diffusion_model.b${String(at)}.weight`,
      { dtype: 'F16', shape: [2, 2] },
    ]),
  ),
  'first_stage_model.w': { dtype: 'F16', shape: [1] },
  'cond_stage_model.w': { dtype: 'F16', shape: [1] },
  ...extra,
});

/** The file system and the cache file in memory: what a scan lists, which headers it opened and what it hashed. */
const fakes = () => {
  const state = {
    found: new Map<string, FoundLocalFile[]>(),
    headers: new Map<string, unknown>(),
    heads: new Map<string, Uint8Array>(),
    opened: [] as string[],
    hashed: [] as string[],
    stored: [] as readonly StoredLocalFile[],
    down: new Set<string>(),
    changed: 0,
    /** Holds every hash until it is let go: the row that waits for its hash can be looked at. */
    hold: Promise.resolve(),
    /** Holds every listing until it is let go: a scan on a slow drive. */
    listing: Promise.resolve(),
  };
  const files: LocalModelFiles = {
    list: async (root, place) => {
      await state.listing;
      if (state.down.has(root)) {
        throw new Error('asleep');
      }
      return state.found.get(`${root}|${place}`) ?? [];
    },
    header: (path) => {
      state.opened.push(path);
      return Promise.resolve(state.headers.get(path));
    },
    head: (path) => {
      state.opened.push(path);
      return Promise.resolve(state.heads.get(path) ?? new Uint8Array());
    },
    hash: async (path) => {
      await state.hold;
      state.hashed.push(path);
      return hex(`hash-of-${path}`);
    },
  };
  const store: LocalModelStore = {
    read: () => Promise.resolve(state.stored),
    write: (list) => {
      state.stored = list;
      return Promise.resolve();
    },
  };
  return { state, files, store };
};

const found = (
  root: string,
  place: FoundLocalFile['place'],
  file: string,
  bytes = 5,
): FoundLocalFile => ({
  root,
  place,
  file,
  path: `${root}/${place}/${file}`,
  bytes,
  mtimeMs: 1,
});

/** The catalog serves one array until it changes: the service's memo reads that. */
const NO_ENTRIES: readonly TemplateEntry[] = [];

const serviceOver = (
  world: ReturnType<typeof fakes>,
  drawn?: (ids: readonly string[]) => ReadonlySet<string>,
  extra: Partial<Parameters<typeof makeLocalModels>[0]> = {},
) =>
  makeLocalModels({
    ...(drawn === undefined ? {} : { drawn }),
    files: world.files,
    store: world.store,
    roots: () => [{ path: 'A' }, { path: 'B' }],
    entries: () => NO_ENTRIES,
    generic: GENERIC,
    families: () => ({}),
    changed: () => {
      world.state.changed += 1;
    },
    onError: () => undefined,
    now: () => 0,
    ...extra,
  });

/** Lets the background hash and its stores finish. */
const settle = async (check: () => boolean): Promise<void> => {
  for (let turn = 0; turn < 200 && !check(); turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

describe('the model files of his own', () => {
  it('has a file that runs unverified until a frame made with it finishes, then tells the studio once', async () => {
    const world = fakes();
    world.state.found.set('A|checkpoints', [found('A', 'checkpoints', 'mine.safetensors')]);
    world.state.headers.set('A/checkpoints/mine.safetensors', whole());
    const made = new Set<string>();
    const models = serviceOver(world, (ids) => new Set(ids.filter((id) => made.has(id))));
    await models.scan();
    await settle(() => models.models()[0]?.entry !== undefined);
    const id = models.models()[0]?.id ?? '';
    expect([...models.unverified()]).toEqual([id]);

    const told = world.state.changed;
    models.noteFrame('some-catalog-model');
    expect(world.state.changed).toBe(told);
    made.add(id);
    models.noteFrame(id);
    expect(world.state.changed).toBe(told + 1);
    expect([...models.unverified()]).toEqual([]);
  });

  it('reads a header again when an older reader made it, and keeps the hash counted for the same file', async () => {
    const world = fakes();
    const item = found('A', 'checkpoints', 'mine.safetensors');
    world.state.found.set('A|checkpoints', [item]);
    world.state.headers.set(item.path, whole());
    world.state.stored = [{ ...item, read: { kind: 'unreadable' }, sha256: hex('counted-before') }];
    const models = serviceOver(world);
    await models.load();
    await models.scan();
    expect(world.state.opened).toEqual([item.path]);
    expect(world.state.stored[0]).toMatchObject({
      read: { kind: 'tensors', shape: 'whole' },
      sha256: hex('counted-before'),
    });
    expect(world.state.hashed).toEqual([]);
  });

  it('lists a file as a row that waits for its hash, then as a model; reads each header once and keeps the list in the cache file', async () => {
    const world = fakes();
    world.state.found.set('A|checkpoints', [found('A', 'checkpoints', 'mine.safetensors')]);
    world.state.headers.set('A/checkpoints/mine.safetensors', whole());
    const models = serviceOver(world);
    let release = (): void => undefined;
    world.state.hold = new Promise<void>((resolve) => {
      release = resolve;
    });

    await models.scan();
    const [first] = models.models();
    expect(first).toMatchObject({
      file: 'mine.safetensors',
      folder: 'checkpoints',
      reason: reasonOf('hashing').text,
      cause: { code: 'hashing' },
    });
    expect(first?.entry).toBeUndefined();

    release();
    await settle(() => models.models()[0]?.entry !== undefined);
    const [counted] = models.models();
    expect(counted?.entry?.manifest.sources?.checkpoint?.variants[0]).toMatchObject({
      id: 'local',
      sha256: hex('hash-of-A/checkpoints/mine.safetensors'),
    });
    expect(world.state.stored[0]?.file).toBe('mine.safetensors');
    expect(world.state.stored[0]?.sha256).toBe(hex('hash-of-A/checkpoints/mine.safetensors'));

    await models.scan();
    await models.scan();
    expect(world.state.opened).toEqual(['A/checkpoints/mine.safetensors']);
    expect(world.state.hashed).toHaveLength(1);
  });

  it('leaves a file an entry or a helper model already names by name and size to it, lists the same name of another size, and one row for a name in two roots', async () => {
    const world = fakes();
    world.state.found.set('A|checkpoints', [
      found('A', 'checkpoints', 'known.safetensors', 100),
      found('A', 'checkpoints', 'Known.safetensors', 101),
      found('A', 'checkpoints', 'twice.safetensors'),
    ]);
    world.state.found.set('B|checkpoints', [found('B', 'checkpoints', 'twice.safetensors')]);
    world.state.found.set('A|diffusion_models', [
      found('A', 'diffusion_models', 'seedvr2.safetensors', 100),
      found('A', 'diffusion_models', 'Seedvr2.safetensors', 101),
    ]);
    const service = makeLocalModels({
      files: world.files,
      store: world.store,
      roots: () => [{ path: 'A' }, { path: 'B' }],
      claimed: () => [{ folder: 'diffusion_models', file: 'seedvr2.safetensors', bytes: 100 }],
      entries: () => [GENERIC],
      generic: GENERIC,
      families: () => ({}),
      changed: () => undefined,
      onError: () => undefined,
      now: () => 0,
    });
    await service.scan();

    expect(service.models().map((model) => model.file)).toEqual([
      'Known.safetensors',
      'Seedvr2.safetensors',
      'twice.safetensors',
    ]);
  });

  it('keeps what it saw in a root that does not answer, drops a file that has gone, and tells nothing when nothing changed', async () => {
    const world = fakes();
    world.state.found.set('A|checkpoints', [found('A', 'checkpoints', 'a.safetensors')]);
    world.state.found.set('B|checkpoints', [found('B', 'checkpoints', 'b.safetensors')]);
    for (const path of ['A/checkpoints/a.safetensors', 'B/checkpoints/b.safetensors']) {
      world.state.headers.set(path, whole());
    }
    const models = serviceOver(world);
    await models.scan();
    await settle(() => world.state.hashed.length === 2);
    const told = world.state.changed;

    world.state.down.add('B');
    world.state.found.set('A|checkpoints', []);
    await models.scan();

    expect(models.models().map((model) => model.file)).toEqual(['b.safetensors']);
    const after = world.state.changed;
    await models.scan();
    expect(world.state.changed).toBe(after);
    expect(after).toBeGreaterThan(told);
  });

  it('keeps a hash counted while a scan was running, so the file is never read twice', async () => {
    const world = fakes();
    world.state.found.set('A|checkpoints', [found('A', 'checkpoints', 'mine.safetensors')]);
    world.state.headers.set('A/checkpoints/mine.safetensors', whole());
    const models = serviceOver(world);
    let releaseHash = (): void => undefined;
    world.state.hold = new Promise<void>((resolve) => {
      releaseHash = resolve;
    });
    await models.scan();

    let releaseList = (): void => undefined;
    world.state.listing = new Promise<void>((resolve) => {
      releaseList = resolve;
    });
    const slow = models.scan();
    releaseHash();
    await settle(() => world.state.stored[0]?.sha256 !== undefined);
    releaseList();
    await slow;
    await settle(() => false);

    expect(models.models()[0]?.entry).toBeDefined();
    expect(world.state.stored[0]?.sha256).toBe(hex('hash-of-A/checkpoints/mine.safetensors'));
    expect(world.state.hashed).toHaveLength(1);
  });

  it('serves a model counted in an earlier run from the cache file at once', async () => {
    const world = fakes();
    world.state.found.set('A|checkpoints', [found('A', 'checkpoints', 'mine.safetensors')]);
    world.state.headers.set('A/checkpoints/mine.safetensors', whole());
    await serviceOver(world).scan();
    await settle(() => world.state.stored[0]?.sha256 !== undefined);

    const restarted = serviceOver(world);
    await restarted.load();

    expect(restarted.models()[0]?.entry).toBeDefined();
  });

  it('opens a GGUF file once the engine has the pack, with no new scan', async () => {
    const world = fakes();
    const signature = { exact: hex('flux'), names: hex('nflux') };
    const bare = {
      ...GENERIC,
      manifest: {
        ...GENERIC.manifest,
        id: 'flux-own',
        sources: {
          diffusion: { ...GENERIC.manifest.sources?.checkpoint, folder: 'diffusion_models' },
        },
        catalog: { ...GENERIC.manifest.catalog, roles: { diffusion: 'diffusion' }, signature },
      },
      bindings: { ...GENERIC.bindings, files: { diffusion: { node: '1', input: 'unet' } } },
    } as unknown as TemplateEntry;
    const item = found('A', 'diffusion_models', 'm-Q4.gguf');
    world.state.stored = [
      {
        ...item,
        read: { kind: 'gguf', shape: 'bare', signature, rev: LOCAL_READ_REV },
        sha256: hex('counted'),
      },
    ];
    let pack = false;
    const entries = [bare];
    const models = serviceOver(world, undefined, { entries: () => entries, gguf: () => pack });
    await models.load();
    expect(models.models()[0]).toMatchObject({
      cause: reasonOf('engine-update').cause,
      family: 'flux-own',
    });
    expect(models.models()[0]?.entry).toBeUndefined();
    pack = true;
    expect(models.models()[0]).toMatchObject({ family: 'flux-own', familyFrom: 'file' });
    expect(models.models()[0]?.entry).toBeDefined();
  });

  it('makes a model of an installed checkpoint from its record, lists no row for its file and opens and hashes nothing', async () => {
    const world = fakes();
    const record: HubInstall = {
      repo: 'acme/finetune',
      revision: 'd'.repeat(40),
      path: 'sub/x.safetensors',
      bytes: 7,
      sha256: 'e'.repeat(64),
      folder: 'checkpoints',
      read: readLocalHeader(whole()),
      at: 1,
    };
    world.state.found.set('A|checkpoints', [
      found('A', 'checkpoints', 'hf\\acme\\finetune\\sub\\x.safetensors', 7),
      found('A', 'checkpoints', 'hf\\acme\\finetune\\sub\\x.safetensors', 8),
    ]);
    const installs = [{ id: 'hf-acme-finetune-0a1b2c3d', record }];
    const models = serviceOver(world, () => new Set(), { installs: () => installs });
    await models.scan();
    await settle(() => false);

    const listed = models.models();
    expect(listed.map((model) => model.id)).toEqual([
      expect.stringMatching(/^local-/),
      'hf-acme-finetune-0a1b2c3d',
    ]);
    const [, hub] = listed;
    expect(hub).toMatchObject({ repo: 'acme/finetune' });
    const manifest = hub?.entry?.manifest;
    expect(manifest?.catalog).toMatchObject({ source: 'hub', card: 'acme/finetune' });
    expect(manifest?.sources?.checkpoint).toMatchObject({
      folder: 'checkpoints/hf/acme/finetune/sub',
      default: 'hub',
      variants: [
        {
          id: 'hub',
          origin: 'community',
          sha256: record.sha256,
          url: `https://huggingface.co/acme/finetune/resolve/${record.revision}/sub/x.safetensors`,
        },
      ],
    });
    expect([...models.unverified()]).toContain('hf-acme-finetune-0a1b2c3d');
    // only the other size of the same name is his own file: the one the record names is the installed model's
    expect(world.state.opened).toEqual(['A/checkpoints/hf\\acme\\finetune\\sub\\x.safetensors']);
    expect(world.state.hashed).toEqual([]);
  });
});
