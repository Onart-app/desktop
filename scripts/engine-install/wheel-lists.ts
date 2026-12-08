/**
 * The development-time writer of the engine's file lists: for each torch build, the one file of every package its lock pins (the
 * wheel the install's platform takes) with the URL and sha256 it is fetched by, found by hash in the indexes; and the Python
 * archive uv would fetch. The install reads these and asks no index. The indexes come in through {@link PackageIndex}, so a test
 * writes the lists over a fake one.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  normalizedName,
  parseLock,
  PYTHON_ARCHIVE_FILE,
  PythonArchiveSchema,
  wheelListFile,
} from '../../packages/infra/src/engine/install/wheel-list.ts';

import type {
  LockPin,
  PackageFile,
  PythonArchive,
  WheelList,
} from '../../packages/infra/src/engine/install/wheel-list.ts';
import type { RunCommand } from '../../packages/infra/src/engine/install/types.ts';

/** One file an index offers for a package. */
export interface IndexFile {
  readonly file: string;
  readonly url: string;
  /** Absent where an index's page links a file with no hash (AMD's). */
  readonly sha256?: string;
  /** Absent where the index's listing states none (a simple page); {@link PackageIndex.sizeOf} then asks. */
  readonly size?: number;
}

/** What the writer asks the indexes. */
export interface PackageIndex {
  /** The files PyPI's JSON API lists for `name` at `version`; none when PyPI has no such release. */
  pypi(name: string, version: string): Promise<readonly IndexFile[]>;
  /** The files the simple page of `index` lists for `name` (every version of it). */
  simple(index: string, name: string): Promise<readonly IndexFile[]>;
  /** The size of the file at `url`, in bytes. */
  sizeOf(url: string): Promise<number>;
}

/** What a platform's lists are written for; Windows is the only one until another platform has a release. */
export interface ListPlatform {
  /** The name the argument takes. */
  readonly id: 'windows';
  /** The wheel platform tags the install takes. */
  readonly platforms: ReadonlySet<string>;
  /** The Python tag of the interpreter (`cp312`) and the newest minor an `abi3` wheel may be built for. */
  readonly python: { readonly tag: string; readonly minor: number };
}

/** Windows on CPython 3.12, as the locks are compiled for. */
export const WINDOWS: ListPlatform = {
  id: 'windows',
  platforms: new Set(['win_amd64']),
  python: { tag: 'cp312', minor: 12 },
};

/** What a wheel's three tags say of the platform: where it runs, for which Python, with which ABI. */
interface Fit {
  readonly here: boolean;
  readonly own: boolean;
  readonly generic: boolean;
  readonly stable: boolean;
  readonly abi: ReadonlySet<string>;
  readonly tag: string;
}

/** The wheel's fit, or undefined when it runs neither on the platform nor everywhere. */
const fitOf = (file: string, platform: ListPlatform): Fit | undefined => {
  const [python = '', abi = '', where = ''] = file.slice(0, -'.whl'.length).split('-').slice(-3);
  const pythons = python.split('.');
  const wheres = where.split('.');
  const here = wheres.some((one) => platform.platforms.has(one));
  if (!here && !wheres.includes('any')) return undefined;
  const minorOf = (one: string): number => Number(/^cp3(\d+)$/.exec(one)?.[1] ?? Number.NaN);
  return {
    here,
    own: pythons.includes(platform.python.tag),
    generic: pythons.some((one) => one === 'py3' || one === 'py30' || one === 'py2'),
    stable: pythons.some((one) => minorOf(one) <= platform.python.minor),
    abi: new Set(abi.split('.')),
    tag: platform.python.tag,
  };
};

/** The ways a wheel suits the platform, best first: its position is the wheel's rank. */
const FITS: readonly ((fit: Fit) => boolean)[] = [
  (fit) => fit.here && fit.own && fit.abi.has(fit.tag),
  (fit) => fit.here && fit.own && fit.abi.has('abi3'),
  (fit) => fit.here && fit.stable && fit.abi.has('abi3'),
  (fit) => fit.here && fit.own && fit.abi.has('none'),
  (fit) => fit.here && fit.generic,
  (fit) => fit.own && fit.abi.has('none'),
  (fit) => fit.generic,
];

/** How much a wheel suits the platform, lower first, or undefined when it does not run there. */
const wheelRank = (file: string, platform: ListPlatform): number | undefined => {
  const fit = file.endsWith('.whl') ? fitOf(file, platform) : undefined;
  const rank = fit === undefined ? -1 : FITS.findIndex((suits) => suits(fit));
  return rank < 0 ? undefined : rank;
};

/** Where a source archive stands among the files of a package: after every wheel. */
const SDIST_RANK = 100;

const rankOf = (file: string, platform: ListPlatform): number | undefined =>
  /\.(tar\.gz|zip)$/.test(file) ? SDIST_RANK : wheelRank(file, platform);

/** The version a file's name states (`torch-2.10.0+cu130-cp312-…` is `2.10.0+cu130`, `rocm-10.0.0.tar.gz` is `10.0.0`), lower case. */
const wheelVersion = (file: string): string | undefined =>
  file.endsWith('.whl')
    ? file.split('-')[1]?.toLowerCase()
    : file
        .replace(/\.(tar\.gz|zip)$/, '')
        .split('-')
        .at(-1)
        ?.toLowerCase();

/**
 * The file of `candidates` the install takes: among those whose sha256 the pin allows, the wheel that suits the platform best, a
 * source archive only when no wheel suits. A file an index lists with no sha256 (AMD's) is taken by its name's version when the
 * pin allows exactly one hash, which is then its sha256: the downloader checks that hash, so a wrong guess fails and is never installed.
 */
const chooseFile = (
  pin: LockPin,
  candidates: readonly IndexFile[],
  platform: ListPlatform,
): (IndexFile & { readonly sha256: string }) | undefined => {
  const lone = pin.hashes.size === 1 ? [...pin.hashes][0] : undefined;
  return candidates
    .flatMap((one) => {
      const sha256 =
        one.sha256 ??
        (lone !== undefined && wheelVersion(one.file) === pin.version.toLowerCase()
          ? lone
          : undefined);
      const rank = rankOf(one.file, platform);
      return sha256 === undefined || rank === undefined || !pin.hashes.has(sha256)
        ? []
        : [{ one: { ...one, sha256 }, rank }];
    })
    .sort((a, b) => a.rank - b.rank || a.one.file.localeCompare(b.one.file))[0]?.one;
};

/** The file of one pin, from PyPI first and then from the build's own index. */
const fileOf = async (
  pin: LockPin,
  indexes: { readonly index: PackageIndex; readonly torchIndex: string },
  platform: ListPlatform,
): Promise<PackageFile> => {
  const { index, torchIndex } = indexes;
  const found =
    chooseFile(pin, await index.pypi(pin.name, pin.version), platform) ??
    chooseFile(pin, await index.simple(torchIndex, pin.name), platform);
  if (found === undefined) {
    throw new Error(
      `no file of ${pin.name} ${pin.version} on PyPI or ${torchIndex} suits ${platform.id} and has a sha256 its lock allows`,
    );
  }
  return {
    name: pin.name,
    version: pin.version,
    file: found.file,
    url: found.url,
    sha256: found.sha256,
    size: found.size ?? (await index.sizeOf(found.url)),
  };
};

/** What the list of one build is written from. */
interface ListInput {
  /** The build's lock file name and its text. */
  readonly lock: string;
  readonly lockText: string;
  /** The text of the build constraints: their pins (the build backend of a source-only package) are fetched too. */
  readonly constraintsText: string;
  /** The build's own torch index (`https://download.pytorch.org/whl/cu130`). */
  readonly torchIndex: string;
  readonly index: PackageIndex;
  readonly platform: ListPlatform;
}

/**
 * The file list of one build: a file for every pin of its lock and of the build constraints, in the lock's order. A pin that no
 * index has a matching file for stops the writer: a list never holds a guess.
 */
const buildWheelList = async (input: ListInput): Promise<WheelList> => {
  const { lock, lockText, constraintsText, torchIndex, index, platform } = input;
  const pins = [...parseLock(lockText), ...parseLock(constraintsText)];
  const files: PackageFile[] = [];
  for (const pin of pins) {
    const duplicate = files.some(
      (one) => normalizedName(one.name) === normalizedName(pin.name) && one.version === pin.version,
    );
    if (!duplicate) files.push(await fileOf(pin, { index, torchIndex }, platform));
  }
  return { lock, files };
};

/** One row of `uv python list --output-format json`, as far as it is read. */
interface UvPython {
  readonly version?: string;
  readonly url?: string | null;
}

/** The archive facts of a download: its sha256 and size, read from the whole file. */
export type HashOf = (url: string) => Promise<{ readonly sha256: string; readonly size: number }>;

const ARCHIVE_URL = /\/(\d{8})\/([^/]+)$/;

/**
 * The Python archive uv would fetch for `version`: its URL from `uv python list <version> --show-urls`, its release and file name
 * from that URL, and the sha256 and size of its bytes.
 */
export const pythonArchiveOf = async (
  version: string,
  run: RunCommand,
  hash: HashOf,
  options: {
    readonly uv: string;
    readonly cwd: string;
    readonly env: Readonly<Record<string, string>>;
  },
): Promise<PythonArchive> => {
  const ask = (args: readonly string[]) =>
    run({ command: options.uv, args, cwd: options.cwd, env: options.env });
  const uv = /(\d+\.\d+\.\d+)/.exec((await ask(['--version'])).stdout)?.[1];
  if (uv === undefined) throw new Error(`${options.uv} states no version`);
  const result = await ask([
    'python',
    'list',
    version,
    '--only-downloads',
    '--output-format',
    'json',
  ]);
  if (result.code !== 0) throw new Error(`uv python list failed: ${result.stderr.trim()}`);
  const rows = JSON.parse(result.stdout) as readonly UvPython[];
  const url = rows.find((row) => row.version === version && typeof row.url === 'string')?.url;
  const parts = typeof url === 'string' ? ARCHIVE_URL.exec(url) : null;
  if (url === undefined || url === null || parts === null) {
    throw new Error(`uv lists no download of Python ${version} for this platform`);
  }
  const [, release = '', encoded = ''] = parts;
  return PythonArchiveSchema.parse({
    version,
    uv,
    release,
    file: decodeURIComponent(encoded),
    url,
    ...(await hash(url)),
  });
};

/** What the lists are written to and from. */
export interface WriteDeps {
  /** `engines/comfy`: the locks are read there, the lists written there. */
  readonly resources: string;
  /** Each build's lock file and torch index. */
  readonly builds: readonly { readonly lock: string; readonly torchIndex: string }[];
  readonly index: PackageIndex;
  readonly platform: ListPlatform;
  readonly archive: () => Promise<PythonArchive>;
  readonly out: (line: string) => void;
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** Writes the Python archive's file and the list of each build next to its lock. */
export const writeLists = async (deps: WriteDeps): Promise<void> => {
  const { resources, builds, index, platform, out } = deps;
  const constraintsText = await readFile(join(resources, 'build-constraints.txt'), 'utf8');
  await writeFile(join(resources, PYTHON_ARCHIVE_FILE), json(await deps.archive()));
  out(`wrote ${PYTHON_ARCHIVE_FILE}`);
  for (const { lock, torchIndex } of builds) {
    const lockText = await readFile(join(resources, lock), 'utf8');
    const list = await buildWheelList({
      lock,
      lockText,
      constraintsText,
      torchIndex,
      index,
      platform,
    });
    await writeFile(join(resources, wheelListFile(lock)), json(list));
    out(`wrote ${wheelListFile(lock)}: ${String(list.files.length)} files`);
  }
};
