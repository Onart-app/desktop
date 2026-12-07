/**
 * The pin of the engine's sources: ComfyUI and each node pack, read from one file on disk (`engines/comfy/engine-pins.json`,
 * shipped in the app's resources) at each status and install call. The file has one owner; a studio started before a
 * land reads the file again, never its memory. The per-file lists beside it (`files/<commit12>.json`) say what each archive
 * unpacks to, so an archive whose bytes moved (GitHub may repack one) is still accepted when every file is the one pinned.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Sha256Schema } from '@onart/contracts';
import { z } from 'zod';

/** The pins file, relative to the resources folder. */
export const PINS_FILE = 'engine-pins.json';
/** The folder of the per-file lists, relative to the resources folder. */
export const FILE_LISTS_DIR = 'files';

const SourceSchema = z.object({
  /** `owner/name` on GitHub. */
  repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
  /** The full commit hash the source is fetched by (no tag that could move). */
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  /** The archive of that commit: `https://codeload.github.com/<owner>/<repo>/tar.gz/<commit>`. */
  url: z.string().min(1),
  /** sha256 and size of the archive when it was recorded. */
  sha256: Sha256Schema,
  size: z.int().positive(),
});

/** One fetched source: its repository, commit and archive. */
export type PinnedSource = z.infer<typeof SourceSchema>;

/** A node pack's folder name under `custom_nodes`: one plain name, never a path. */
const PackNameSchema = z.string().regex(/^[A-Za-z0-9][\w.-]*$/);

/** One file of the llama.cpp release the app ships: a zip of the release page, with the sha256 and size GitHub states for it. */
const LlamaAssetSchema = z.object({
  /** The zip's file name: one plain name. */
  name: z.string().regex(/^[\w.-]+\.zip$/),
  url: z.string().min(1),
  sha256: Sha256Schema,
  size: z.int().positive(),
});

/**
 * The llama.cpp build the app ships (`engines/llama`): its number (`b12327`) and the release's zips that make the folder (the CUDA
 * build, the CUDA runtime), unpacked flat into one folder in this order.
 */
const LlamaPinSchema = z.object({
  build: z.int().positive(),
  assets: z.array(LlamaAssetSchema).min(1),
});

/** The pinned llama.cpp build. */
export type LlamaPin = z.infer<typeof LlamaPinSchema>;

/**
 * What an install downloads besides the pinned sources, as measured when the lock was pinned: the managed Python and, for each torch
 * build, the packages of its lock (the sum of the files uv fetches on a cold cache). A build with no entry has no size to name.
 */
const DownloadPinSchema = z.object({
  python: z.int().positive(),
  packages: z.record(z.string(), z.int().positive()),
});

/** What `engine-pins.json` holds. `llama` and `download` are optional so the ComfyUI install, which never reads them, keeps working on a file without them. */
export const EnginePinsSchema = z.object({
  comfyui: SourceSchema.extend({ tag: z.string().min(1) }),
  packs: z.array(SourceSchema.extend({ name: PackNameSchema })),
  llama: LlamaPinSchema.optional(),
  download: DownloadPinSchema.optional(),
});

/** The pinned sources of the engine. */
export type EnginePins = z.infer<typeof EnginePinsSchema>;

/** A path of a unpacked file, relative to the source's folder: forward slashes, no `..`, nothing absolute. */
const FilePathSchema = z
  .string()
  .min(1)
  .refine(
    (path) => !path.includes('\\') && !path.startsWith('/') && !/(^|\/)\.\.?(\/|$)|:/.test(path),
    'a path inside the folder',
  );

/** What a source's archive unpacks to: each file's path, size and sha256. */
const FileListSchema = z.object({
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  files: z.array(
    z.object({ path: FilePathSchema, size: z.int().nonnegative(), sha256: Sha256Schema }),
  ),
});

/** One checked file list. */
export type FileList = z.infer<typeof FileListSchema>;

/** The list's file name for a commit, relative to the resources folder. */
export const fileListFile = (commit: string): string =>
  join(FILE_LISTS_DIR, `${commit.slice(0, 12)}.json`);

/** The text of a JSON file without a byte order mark. */
const readText = async (file: string): Promise<string> => {
  const text = await readFile(file, 'utf8');
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
};

const readJson = async (file: string): Promise<unknown> =>
  JSON.parse(await readText(file)) as unknown;

/**
 * The pins in `resources`, read now.
 * @throws Error when the file is missing or not what it says it is
 */
export const readEnginePins = async (resources: string): Promise<EnginePins> =>
  EnginePinsSchema.parse(await readJson(join(resources, PINS_FILE)));

/**
 * The file list of the source at `commit` in `resources`.
 * @throws Error when it is missing, is not a list, or names another commit
 */
export const readFileList = async (resources: string, commit: string): Promise<FileList> => {
  const list = FileListSchema.parse(await readJson(join(resources, fileListFile(commit))));
  if (list.commit !== commit) throw new Error(`${fileListFile(commit)} lists ${list.commit}`);
  return list;
};

/** Every source of the pins: ComfyUI first, then the packs. */
export const sourcesOf = (pins: EnginePins): readonly PinnedSource[] => [
  pins.comfyui,
  ...pins.packs,
];

/**
 * What a whole ComfyUI install downloads on a cold cache for `build`: the sources, Python and the build's packages.
 * @returns undefined when the pins hold no measure for the build
 */
export const comfyDownloadBytes = (pins: EnginePins, build: string): number | undefined => {
  const packages = pins.download?.packages[build];
  if (pins.download === undefined || packages === undefined) return undefined;
  return sourcesOf(pins).reduce((sum, { size }) => sum + size, pins.download.python + packages);
};

/** What llama.cpp's pinned zips weigh together; undefined when the app pins no build. */
export const llamaDownloadBytes = (pin: LlamaPin | undefined): number | undefined => {
  const bytes = pin?.assets.reduce((sum, { size }) => sum + size, 0) ?? 0;
  return bytes > 0 ? bytes : undefined;
};

/** The shape a record keeps for a pack: its name and commit. */
export interface RecordedPack {
  readonly name: string;
  readonly commit: string;
}

/** The packs of the pins as the install record and the status name them. */
export const recordedPacksOf = (pins: EnginePins): RecordedPack[] =>
  pins.packs.map(({ name, commit }) => ({ name, commit }));
