import { isLaterSplitPart, isProjectorFile, pairProjector, splitSetOf } from '../domain/files.ts';
import { makeFileMemory } from './llm-file-memory.ts';
import { buildInstalled, factsOf } from './llm-installed.ts';

import type { GpuProbe, MemoryProbe } from '../../system/index.ts';
import type { InstalledContext, ScannedFile } from './llm-installed.ts';
import type { LlmFiles, LlmHashCache, LlmOriginStore, LlmRoot } from './ports.ts';
import type {
  GgufHeader,
  LlmInstalled,
  LlmInstalledList,
  LlmModelOverrides,
} from '@onart/contracts';

/** What `makeLlmCatalog` needs. */
export interface LlmCatalogDeps {
  readonly files: LlmFiles;
  readonly hashes: LlmHashCache;
  readonly origins: LlmOriginStore;
  readonly gpu: GpuProbe;
  readonly memory: MemoryProbe;
  /** The model roots in search order (the first of an id wins), read on every scan. */
  readonly roots: () => readonly LlmRoot[];
  /** The user's own values per installed id (`llm.local.models`), read on every list. */
  readonly overrides: () => Readonly<Record<string, LlmModelOverrides>>;
  /** Hears that a background hash finished, so an origin may now match: the server emits `llm.hub {installed}`. */
  readonly onChange?: () => void;
  /** Hears a file that could not be read or hashed (it is retried only after it changes). */
  readonly onError?: (error: unknown, path: string) => void;
}

/** An installed model with the files a start needs. */
export interface LlmResolved {
  readonly installed: LlmInstalled;
  /** Absolute path of the model file. */
  readonly modelPath: string;
  /** Absolute path of its vision projector. */
  readonly projectorPath?: string;
}

/** A `.gguf` file on disk as the Hugging Face catalog needs it (structurally `llm-hub`'s `LlmInstalledFile`). */
interface LlmDiskFile {
  /** The id: the path under the `llm` folder, `/` separators. */
  readonly id: string;
  /** Absolute path of the file. */
  readonly path: string;
  /** The model root it lies in. */
  readonly root: LlmRoot;
  readonly bytes: number;
  /** A vision projector, as its header (else its name) says. */
  readonly projector?: true;
  /** The file's sha256 once it is known (hashing runs in the background). */
  readonly sha256?: string;
  /** The Hugging Face repo recorded as its origin, when it has one. */
  readonly repo?: string;
}

/** The installed models: the `llm` folders of the model roots, read-only roots included. */
export interface LlmCatalog {
  /** Scans now and returns the runnable models (a quant each) with their parameters, memory need and fit. */
  list(): Promise<LlmInstalledList>;
  /** The model `id` as the supervisor starts it; `undefined` when no such file is installed. */
  resolve(id: string): Promise<LlmResolved | undefined>;
  /**
   * Every `.gguf` on disk, projectors and unreadable ones included, with its hash and origin repo when known: what the
   * Hugging Face catalog compares its files with (is this quant here, is this projector in that folder).
   */
  files(): Promise<LlmDiskFile[]>;
  /** Takes the verified sha256 of a file just downloaded, so it is never hashed again (no I/O until the next scan). */
  rememberHash(path: string, sha256: string): void;
  /** Forgets the headers and hashes of files deleted for good (paths lower case with `/`), in memory and in the saved cache. */
  forget(gone: ReadonlySet<string>): Promise<void>;
  /** Resolves when no hash is running; for tests and shutdown. */
  settled(): Promise<void>;
  /** Ends the background hashing (an aborted hash reports nothing) and resolves once it has unwound; for shutdown. */
  stop(): Promise<void>;
}

/**
 * Whether a file is a vision projector: what its header says (`general.architecture` is `clip`), and only while the header
 * says nothing of it (unread, damaged) what its name says.
 */
const isProjector = ({ file, header }: ScannedFile): boolean => {
  const architecture = factsOf(header)?.architecture;
  return architecture === undefined ? isProjectorFile(file.id) : architecture === 'clip';
};

/** A vision projector carries a vision encoder unless its header says it does not (an audio projector). */
const seesPictures = (header: GgufHeader): boolean =>
  !('broken' in header) && factsOf(header)?.projector?.hasVisionEncoder !== false;

/**
 * The scanned files that stand for a model: not a projector, not a later part of a split model. A split model is its first part
 * standing for all of them (llama-server finds the rest beside it) with the size of all; while a part is missing it is no model yet.
 */
function runnableModels(scanned: readonly ScannedFile[]): ScannedFile[] {
  const bytesById = new Map(scanned.map((item) => [item.file.id, item.file.bytes]));
  return scanned
    .filter((item) => !isProjector(item) && !isLaterSplitPart(item.file.id))
    .flatMap((first) => {
      const set = splitSetOf(first.file.id, bytesById.keys());
      if (set === undefined) {
        return [first];
      }
      const bytes = set.ids.reduce((sum, id) => sum + (bytesById.get(id) ?? 0), 0);
      return set.whole ? [{ ...first, file: { ...first.file, bytes } }] : [];
    });
}

/** The folder new downloads go to: `<first writable root>\llm`; absent with no writable root. */
const downloadFolder = (roots: readonly LlmRoot[]): string | undefined => {
  const root = roots.find((item) => !item.readOnly);
  return root === undefined ? undefined : `${root.path.replace(/[\\/]+$/, '')}\\llm`;
};

/**
 * The catalog of installed models. Scanning is a few `stat`s and cached header reads, so nothing watches a folder; a
 * file is hashed in the background, one at a time, only so an origin (where it came from) can match it by sha256. The
 * GPU's total memory is read once (the first reading that finds a card), not on every scan: nvidia-smi is a process.
 */
export const makeLlmCatalog = (deps: LlmCatalogDeps): LlmCatalog => {
  const memory = makeFileMemory(deps);
  /** The card's total memory: it does not change while the studio runs, so the first reading that succeeds stays. */
  let gpuTotalMb: number | undefined;

  const readGpuTotalMb = async (): Promise<number | null> => {
    gpuTotalMb ??= (await deps.gpu.read())?.totalMb;
    return gpuTotalMb ?? null;
  };

  /** Every `.gguf`, one per id (the first root's wins), headers read once per size and time. */
  const scan = async (): Promise<ScannedFile[]> => {
    await memory.load();
    const seen = new Set<string>();
    const scanned: ScannedFile[] = [];
    for (const file of await deps.files.scan(deps.roots())) {
      if (!seen.has(file.id.toLowerCase())) {
        seen.add(file.id.toLowerCase());
        scanned.push({ file, header: await memory.header(file), sha256: memory.sha256(file) });
      }
    }
    return scanned;
  };

  const resolveAll = async (): Promise<LlmResolved[]> => {
    const scanned = await scan();
    const [gpuTotal, ram] = [await readGpuTotalMb(), deps.memory.read()];
    const context: InstalledContext = {
      overrides: deps.overrides(),
      gpuTotalMb: gpuTotal,
      ramTotalMb: ram?.totalMb ?? null,
    };
    const projectors = scanned
      .filter((item) => isProjector(item) && seesPictures(item.header))
      .map((item) => ({ ...item, id: item.file.id }));
    return runnableModels(scanned)
      .map((model) => {
        const origin = model.sha256 === undefined ? undefined : deps.origins.byHash(model.sha256);
        const paired = pairProjector(
          { id: model.file.id },
          projectors,
          origin?.pairSha256,
          context.overrides[model.file.id]?.projector,
        );
        return {
          installed: buildInstalled(model, paired, origin, context),
          modelPath: model.file.path,
          ...(paired === undefined ? {} : { projectorPath: paired.file.path }),
        };
      })
      .sort(
        (a, b) =>
          a.installed.name.localeCompare(b.installed.name) ||
          a.installed.id.localeCompare(b.installed.id),
      );
  };

  return {
    list: async () => {
      const models = (await resolveAll()).map((item) => item.installed);
      const folder = downloadFolder(deps.roots());
      return folder === undefined ? { models } : { models, folder };
    },
    resolve: async (id) => (await resolveAll()).find((item) => item.installed.id === id),
    files: async () =>
      (await scan()).map((item) => {
        const { file, sha256 } = item;
        const repo = sha256 === undefined ? undefined : deps.origins.byHash(sha256)?.repo;
        return {
          id: file.id,
          ...(isProjector(item) ? { projector: true as const } : {}),
          path: file.path,
          root: file.root,
          bytes: file.bytes,
          ...(sha256 === undefined ? {} : { sha256 }),
          ...(repo === undefined ? {} : { repo }),
        };
      }),
    rememberHash: (path, sha256) => {
      memory.remember(path, sha256);
    },
    forget: (gone) => memory.forget(gone),
    settled: () => memory.settled(),
    stop: () => memory.stop(),
  };
};
