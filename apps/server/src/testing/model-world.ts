/**
 * The world of the model-file API tests: a writable temp model root and a read-only one (the studio's only root where the repo layout's guarded drive holds it; a test passes it as `roots`), and a data dir in one `model-world-*` temp folder per test (`.cache/tmp`), a fake HTTP host on port 0 that
 * serves four small model files (two variants of the diffusion role), and a studio whose sources point at it (a `fetch` that
 * rewrites the pinned Hugging Face host). The user's model folders and the network are never touched.
 */
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { ModelDownloadEventSchema } from '@onart/contracts';
import { makeAdapterRegistry } from '@onart/core';
import { makeFakeRecycler } from '@onart/core/testing';
import { ENGINES_ROOT_RECORD_FILE, MODELS_ROOT_RECORD_FILE, OWNED_FOLDER_FILE } from '@onart/infra';
import { beforeEach } from 'vitest';

import { buildAdapterRegistry } from '../adapters.ts';
import { noGpu } from './no-gpu.ts';
import { closing, downloaderOver, eventsOf, fakeEngines, worldHolder } from './studio-world.ts';

import type {
  Manifest,
  ModelDownloadEvent,
  ModelSource,
  ModelTargetFiles,
  StudioEvent,
} from '@onart/contracts';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { StudioApp } from '../create-app.ts';
import type { HardwareDoor } from '../hardware.ts';
import type { Client } from './studio-world.ts';
import type { FileRevealer } from '@onart/core';
import type { DeletionOverrides } from '../model-deletion.ts';
import type { ModelFileOverrides } from '../model-files.ts';

const holder = worldHolder({ prefix: 'model-world' });

/** One fake model file: its bytes and the source that pins them. */
export interface Blob {
  readonly name: string;
  readonly content: Buffer;
  readonly source: ModelSource;
}

const blob = (name: string, size: number, folder: string): Blob => {
  const content = randomBytes(size);
  return {
    name,
    content,
    source: {
      url: `https://huggingface.co/owner/repo/resolve/${'a'.repeat(40)}/${name}`,
      bytes: size,
      sha256: createHash('sha256').update(content).digest('hex'),
      folder,
    },
  };
};

export const DIFFUSION = blob('diff.safetensors', 150_000, 'diffusion_models');
/** The other diffusion variant (`int4`, community): smaller, never the default. */
export const DIFFUSION_INT4 = blob('diff-int4.safetensors', 100_000, 'diffusion_models');
export const VAE = blob('vae.safetensors', 120_000, 'vae');
export const REMACRI = blob('remacri.pth', 90_000, 'upscale_models');
/** A text encoder two models share: it lies in `text_encoders`, as a catalog model's own. */
export const ENCODER = blob('encoder.safetensors', 110_000, 'text_encoders');
const BLOBS = [DIFFUSION, DIFFUSION_INT4, VAE, REMACRI, ENCODER];

/** The model whose files the fake host serves (the real Qwen manifest with small sources). */
export const MODEL = 'qwen-image-2.1';

/** A manifest variant over a fake file: official unless `extra` says otherwise. */
const variantOf = (one: Blob, id: string, label: string, extra: object = {}) => ({
  id,
  label,
  url: one.source.url,
  bytes: one.source.bytes,
  sha256: one.source.sha256,
  origin: 'official' as const,
  ...extra,
});

/**
 * The real Qwen manifest with small sources: `diffusion` has two variants (`int8`, the default, and the community
 * `int4`), `vae` one; the text encoder is left out. Tests that need other shapes make their own with `{ ...qwen(), sources }`.
 */
export const qwen = (): Manifest => {
  const adapter = buildAdapterRegistry({ mode: 'dev' }).get(MODEL);
  if (adapter === undefined) {
    throw new Error('the qwen adapter is not registered');
  }
  return {
    ...adapter.manifest,
    sources: {
      diffusion: {
        folder: DIFFUSION.source.folder,
        default: 'int8',
        variants: [
          variantOf(DIFFUSION, 'int8', 'INT8'),
          variantOf(DIFFUSION_INT4, 'int4', 'INT4', { origin: 'community' }),
        ],
      },
      vae: {
        folder: VAE.source.folder,
        default: 'bf16',
        variants: [variantOf(VAE, 'bf16', 'BF16')],
      },
    },
  };
};

/** {@link qwen} with the shared text encoder beside its diffusion file and VAE: a model of three parts. */
export const qwenWithEncoder = (): Manifest => {
  const base = qwen();
  return {
    ...base,
    sources: {
      ...base.sources,
      textEncoder: {
        folder: ENCODER.source.folder,
        default: 'int8',
        variants: [variantOf(ENCODER, 'int8', 'INT8', { cpu: true })],
      },
    },
  };
};

/** The folders of the running test, and how the fake host answers (reset before each test). */
export const world = {
  dataDir: '',
  readOnlyRoot: '',
  writableRoot: '',
  /** The app's own models folder of a configured studio: inside the test's folder, not yet created. */
  modelsHome: '',
  /** Answer every request with this status. */
  status: undefined as number | undefined,
  /** Trickle the body until the client leaves. */
  slow: false,
  /** The Recycle Bin of the studio: a fake that records what it was asked to recycle (the real bin is the user's, never a test's). */
  recycler: makeFakeRecycler(),
};

let fake: Server;

/** The scripted status, 404 when none is set. */
const statusOf = (): number => world.status ?? 404;

/** Answers a request for a fake model file: its bytes, whole or trickled, or the scripted status. */
const answer = (request: IncomingMessage, response: ServerResponse): void => {
  const wanted = BLOBS.find((one) => request.url === `/${one.name}`);
  if (wanted === undefined || world.status !== undefined) {
    response.writeHead(statusOf()).end();
    return;
  }
  response.writeHead(200, { 'content-length': wanted.content.length });
  if (world.slow) {
    trickle(response, wanted.content.length - 1);
  } else {
    response.end(wanted.content);
  }
};

/** Writes filler bytes, never the last one, then holds the socket open until the client leaves. */
const trickle = (response: ServerResponse, limit: number): void => {
  let sent = 0;
  const timer = setInterval(() => {
    const size = Math.min(1000, limit - sent);
    if (size <= 0) {
      clearInterval(timer);
      return;
    }
    sent += size;
    response.write(Buffer.alloc(size));
  }, 20);
  response.on('close', () => {
    clearInterval(timer);
  });
};

/** Registers the hooks that build and remove the world; call once at the top of a test file. */
export const useModelWorld = (): void => {
  // one folder per test and no shared parent: a parallel file's cleanup could remove a shared
  // parent between its mkdir and this mkdtemp
  const kit = holder.use();
  beforeEach(async () => {
    world.status = undefined;
    world.slow = false;
    world.recycler = makeFakeRecycler();
    const base = kit.base();
    world.dataDir = join(base, 'data');
    world.readOnlyRoot = join(base, 'ro');
    world.writableRoot = join(base, 'rw');
    world.modelsHome = join(base, 'home', 'models');
    for (const dir of [world.dataDir, world.readOnlyRoot, world.writableRoot]) {
      mkdirSync(dir);
    }
    fake = createServer(answer);
    await new Promise<void>((resolve) => {
      fake.listen(0, '127.0.0.1', resolve);
    });
    kit.keep(closing(fake));
  });
};

/** The pinned Hugging Face URL, answered by the fake host instead. */
const viaFake: typeof fetch = (input, init) => {
  const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const port = (fake.address() as AddressInfo).port;
  return fetch(`http://127.0.0.1:${String(port)}/${href.slice(href.lastIndexOf('/') + 1)}`, init);
};

/**
 * The adapter registry that agrees with the manifests the file listing uses: the real adapters with those manifests
 * swapped in, so `settings.set` judges `models.variants` against the same variants (an `adapters` option for
 * `createApp`, or nothing: the real registry).
 */
const registryOf = (manifests: readonly Manifest[] | undefined) => {
  if (manifests === undefined) {
    return {};
  }
  const real = buildAdapterRegistry({ mode: 'dev' });
  return {
    adapters: makeAdapterRegistry(
      manifests.flatMap((manifest) => {
        const adapter = real.get(manifest.id);
        return adapter === undefined ? [] : [{ ...adapter, manifest }];
      }),
    ),
  };
};

/** The doors a test of the model world may replace besides the model overrides. */
interface StudioDoors {
  deletion?: DeletionOverrides | undefined;
  hardware?: HardwareDoor | undefined;
  /** Explorer's «show this file»; the world's own only records nothing. */
  revealer?: FileRevealer | undefined;
}

/** A studio of the model world: its app, address, client and the events it holds. */
interface ModelWorldStudio {
  readonly app: StudioApp;
  /** The studio's address, for a client that speaks as someone else than the user's SPA. */
  readonly url: string;
  readonly client: Client;
  /** Every `models.download` event the store holds, in order. */
  readonly downloads: () => ModelDownloadEvent[];
  /** Every event of this type the store holds, in order. */
  readonly eventsOf: (type: StudioEvent['type']) => StudioEvent[];
}

/** A studio over these model overrides, its client and its `models.download` events. */
const startWith = async (
  models: ModelFileOverrides,
  modelsHome: string | undefined,
  { deletion, hardware, revealer }: StudioDoors = {},
): Promise<ModelWorldStudio> => {
  const { app, studio, client } = await holder.get().start({
    dataDir: world.dataDir,
    modelsHome,
    options: {
      engines: fakeEngines,
      gpu: noGpu,
      models,
      ...(hardware && { hardware }),
      ...(revealer && { revealer }),
      deletion: { recycler: world.recycler, ...deletion },
      ...registryOf(models.manifests),
    },
  });
  return {
    app,
    url: studio.url,
    client,
    downloads: () =>
      eventsOf(studio, 'models.download').map((event) =>
        ModelDownloadEventSchema.parse(event.data),
      ),
    eventsOf: (type) => eventsOf(studio, type),
  };
};

/** Writes a fake model file (or other bytes under its name) into a root; answers its path. */
export const put = (root: string, one: Blob, content: Buffer = one.content): string => {
  const dir = join(root, one.source.folder);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, one.name);
  writeFileSync(path, content);
  return path;
};

/** One file of one target in a `models.files` answer: the variant named, else the chosen one of the role. */
export const fileOf = (targets: ModelTargetFiles[], id: string, role: string, variant?: string) =>
  targets
    .find((target) => target.id === id)
    ?.files.find(
      (file) =>
        file.role === role &&
        (variant === undefined ? file.variant?.chosen !== false : file.variant?.id === variant),
    );

/** Every path under a root, sorted, without the studio's own records of who uses the folder (they are no model file). */
export const tree = (root: string): string[] =>
  readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter(
      (path) =>
        ![ENGINES_ROOT_RECORD_FILE, MODELS_ROOT_RECORD_FILE, OWNED_FOLDER_FILE].some((record) =>
          path.startsWith(record),
        ),
    )
    .sort();

/** The rows of the studio's record of downloaded model files (`model_origins`), read from its database beside the running studio. */
export const originsOf = (): { sha256: string; path: string; bytes: number }[] => {
  const db = new DatabaseSync(join(world.dataDir, 'studio.db'), { readOnly: true });
  try {
    return db.prepare('SELECT sha256, path, bytes FROM model_origins ORDER BY path').all() as {
      sha256: string;
      path: string;
      bytes: number;
    }[];
  } finally {
    db.close();
  }
};

/** The states a file went through in the events, in order. */
export const stateOf = (events: ModelDownloadEvent[], name: string): string[] =>
  events.filter((event) => event.name === name).map((event) => event.state);

/** A studio over the world's roots (one read-only) and the fake host; `extra` replaces parts of the default overrides. */
export const startStudio = (
  extra: Partial<ModelFileOverrides> = {},
  deletion?: DeletionOverrides,
  hardware?: HardwareDoor,
  revealer?: FileRevealer,
) =>
  startWith(
    {
      roots: [{ path: world.writableRoot, readOnly: false }],
      manifests: [qwen()],
      postprocess: [{ kind: 'upscale-2048', file: REMACRI.name, source: REMACRI.source }],
      ...extra,
      downloader: { ...downloaderOver(viaFake), ...extra.downloader },
    },
    world.writableRoot, // the studio's download root: the only one a delete may move files out of
    { deletion, hardware, revealer },
  );

/** A studio with the real manifests and post-processing list over one empty writable root. */
export const startRealStudio = () =>
  startWith({ roots: [{ path: world.writableRoot, readOnly: false }] }, world.writableRoot);

/**
 * A studio over the fake host and the fake manifests but the config's own model roots
 * (`paths.models`, else the app's own `modelsHome`), as in production. `modelsHome` is the test's own folder by default; pass
 * a path on C: (an install there: read-only) for a studio with no writable root until a test sets one.
 */
export const startConfiguredStudio = (modelsHome: string = world.modelsHome) =>
  startWith(
    {
      manifests: [qwen()],
      postprocess: [{ kind: 'upscale-2048', file: REMACRI.name, source: REMACRI.source }],
      downloader: downloaderOver(viaFake),
    },
    modelsHome,
  );

/** The id of {@link otherModel}. */
export const OTHER_MODEL = 'qwen-other';

/**
 * A second model that shares {@link MODEL}'s VAE and has weights of its own (the int4 file): deleting one of the two must never take
 * the VAE away from the other. Pass it with `qwen()` as `manifests`.
 */
export const otherModel = (): Manifest => {
  const base = qwen();
  return {
    ...base,
    id: OTHER_MODEL,
    label: 'Other',
    sources: {
      diffusion: {
        folder: DIFFUSION_INT4.source.folder,
        default: 'only',
        variants: [variantOf(DIFFUSION_INT4, 'only', 'ONLY')],
      },
      ...(base.sources?.vae === undefined ? {} : { vae: base.sources.vae }),
    },
  };
};
