/**
 * Everything the installer pins: the ComfyUI commit, the Python build, the uv flags and the
 * disk estimate. Changing a pin needs a parity
 * run: pictures may change (a key does not follow the lock, see `keyLock`).
 */
import { join } from 'node:path';

import { DEFAULT_TORCH_BUILD } from '@onart/contracts';

import { PINS_FILE } from './engine-pins.ts';
import { PYTHON_ARCHIVE_FILE, wheelListFile } from './wheel-list.ts';

import type { TorchBuild } from '@onart/contracts';

/** The uv-managed CPython the venv is made from. */
export const PYTHON_VERSION = '3.12.13';

/**
 * A lock compile sees only uploads up to the day after the ComfyUI tag (v0.44.2, 2026-11-06). A plain compile at that date still
 * floats the names `requirements.in` leaves loose, so a re-lock also holds the other pins of the lock before it; only the
 * names `requirements.in` changes then move.
 */
const LOCK_AS_OF = '2026-11-07T00:00:00Z';

/** The indexes a lock is compiled with: the build's torch index, then PyPI for the rest (a lock does not record them). */
const torchIndexArgs = (torchIndex: string): readonly string[] => [
  ...['--index-url', torchIndex],
  ...['--extra-index-url', 'https://pypi.org/simple', '--index-strategy', 'unsafe-best-match'],
];

/** The file that pins, with hashes, the build backend of a package that ships only a source archive (wget's setuptools). */
export const BUILD_CONSTRAINTS = 'build-constraints.txt';

/** How a lock is compiled and synced with {@link BUILD_CONSTRAINTS}. */
export const BUILD_ARGS = ['--build-constraints', BUILD_CONSTRAINTS];

/** ComfyUI requirements the headless engine leaves out; requirements.in says why. */
export const SKIPPED_REQUIREMENTS = [
  'comfyui-frontend-package',
  'comfyui-workflow-templates',
  'comfyui-embedded-docs',
];

/** What a lock is compiled for: Python 3.12 on Windows, whatever machine compiles it. */
const LOCK_TARGET: readonly string[] = [
  '--python-version',
  '3.12',
  '--python-platform',
  'x86_64-pc-windows-msvc',
];

/** What a by-hand re-lock holds the other pins to (see {@link LOCK_AS_OF}); a compile with no lock before it has none. */
const PREVIOUS_LOCK_PINS = '<the non-torch pins of the lock before it, setuptools aside>';

/**
 * The command a lock header names, for whoever compiles it again by hand. The `cu130` lock keeps the header it has; another
 * build's is the `uv pip compile` line itself, run in the engine folder: its torch lines swapped by the build's overrides file,
 * its own index. A dated build's line holds the pins of the lock it replaces.
 */
export const compileCommand = (build: TorchBuild): string => {
  const { lock, overrides, torchIndex, pins } = TORCH_BUILDS[build];
  if (build === DEFAULT_TORCH_BUILD || overrides === null) return 'node scripts/engine-install.ts';
  const pinned =
    pins === null
      ? ['--exclude-newer', LOCK_AS_OF, '--constraint', PREVIOUS_LOCK_PINS]
      : ['--constraint', `<the non-torch pins of ${pins.from}, setuptools aside>`];
  const line = [
    ...['uv pip compile requirements.in -o', lock, '--generate-hashes'],
    ...[...LOCK_TARGET, ...pinned, '--override', overrides.replaceAll('\\', '/')],
    ...[...BUILD_ARGS, ...torchIndexArgs(torchIndex)],
  ].join(' ');
  return pins === null ? line : `${line} (no --exclude-newer: ${pins.why})`;
};

/**
 * The oldest uv the installer accepts from PATH (the repo's own studio; an installed app runs the uv it ships). Tested with uv
 * 0.11.23; the flags we pass need the uv 0.11 line. ComfyUI and its packs come as archives: no git is used.
 */
export const MIN_VERSIONS = { uv: '0.11.0' } as const;

/** A file fetched from `url` and kept only when its bytes hash to `sha256`. */
export interface PinnedFile {
  readonly url: string;
  readonly sha256: string;
}

/** uv's release the engine install runs: the Windows x64 zip (with its size) and the two licence texts of its tag, each by sha256. */
export interface UvPin {
  readonly version: string;
  readonly zip: PinnedFile & { readonly size: number };
  /** The licence files, kept beside `uv.exe` (redistribution keeps the notice), by their file name. */
  readonly licences: Readonly<Record<string, PinnedFile>>;
}

const UV_VERSION = '0.13.7';

/**
 * uv 0.13.7 as Astral publishes it (the release's own `.sha256` agrees with the zip's digest here): the one uv that installs the
 * engine. The app ships this copy in `resources/uv`; the repo's own studio fetches it once into `.cache/tools/uv`
 * (`scripts/dev-uv.ts`). Which release of a Python build a uv takes is part of the uv, so the Python archive pinned beside the
 * locks is the one this uv asks for. A new version is a new pin and a new line in the notice; the build's plan reads it from here.
 */
export const UV_PIN: UvPin = {
  version: UV_VERSION,
  zip: {
    url: `https://github.com/astral-sh/uv/releases/download/${UV_VERSION}/uv-x86_64-pc-windows-msvc.zip`,
    sha256: '0cdc5b38fe5a8168ed6a25814f5ba43c21d313dd3187314fccb37b7cec46e021',
    size: 15236317,
  },
  licences: {
    'LICENSE-MIT': {
      url: `https://raw.githubusercontent.com/astral-sh/uv/${UV_VERSION}/LICENSE-MIT`,
      sha256: '860e3d7a86b84e6a7012c7a635fc64df475cebc6cce34dfeb73a5982ec58176c',
    },
    'LICENSE-APACHE': {
      url: `https://raw.githubusercontent.com/astral-sh/uv/${UV_VERSION}/LICENSE-APACHE`,
      sha256: 'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4',
    },
  },
};

/** Where the repo's own studio keeps the pinned uv, under a repo's root: `<root>/.cache/tools/uv/<version>/uv.exe`. */
export const devUvExe = (root: string, version: string = UV_PIN.version): string =>
  join(root, '.cache', 'tools', 'uv', version, 'uv.exe');

/** Bytes in one GiB. */
export const GIB = 1024 ** 3;

/**
 * Disk estimate in GiB, apart from the packages (a build's own, see {@link TORCH_BUILDS}): Python + checkout + runtime
 * caches, and the free space the studio keeps (it warns under 5 GB).
 */
export const DISK = { extras: 0.7, margin: 5 } as const;

/** What the torch check looks for: a CUDA or ROCm device (both through `torch.cuda`), an XPU device, or none. */
export type VerifyKind = 'cuda' | 'hip' | 'xpu' | 'none';

/** One torch build as the installer needs it. */
export interface TorchBuildSpec {
  /** The build's lock file, in the engine folder and in the app's engine files. */
  readonly lock: string;
  /**
   * The name the build's frames carry in their keys (`lock.` and 8 hex): a literal, the value of the build's lock file when
   * frames were first made, so an engine update that moves the lock keeps every stored key answering. It moves only
   * deliberately, when a parity run shows the whole build's pictures changed (one model alone takes a `version` bump instead).
   */
  readonly keyLock: string;
  /** The uv overrides file that swaps only the torch lines of `requirements.in` when the lock is compiled; none for `cu130`. */
  readonly overrides: string | null;
  /**
   * Set when the build's index carries no upload dates, so `--exclude-newer` would filter its torch out: the compile is
   * constrained instead by the non-torch pins of the dated lock `from`, and `why` closes the header.
   */
  readonly pins: { readonly from: string; readonly why: string } | null;
  /** The build's own index of torch (and of the packages built for its device); the lock's other files come from PyPI. */
  readonly torchIndex: string;
  /** What the install's torch check looks for. */
  readonly verify: VerifyKind;
  /** The heading of the torch check. */
  readonly verifyLabel: string;
  /**
   * Disk estimate in GiB: the unpacked packages (torch 2.10 + cu130 alone measured 2.6 GiB), and the transient wheel
   * downloads. The ROCm figure is an estimate: its wheels carry the ROCm libraries.
   */
  readonly disk: { readonly packages: number; readonly download: number };
}

const DEVICE_CHECK = 'check torch + ';
const ONE_OPERATION = '(one tiny operation on the device)';

/**
 * The torch builds, one lock each from the same `requirements.in` (hashes in every lock, so each install is reproducible).
 * `cu130` is NVIDIA's current build and stays exactly as it was: its lock, its indexes and so every adapter version. The
 * others swap only the torch lines, by an overrides file given to the compile.
 */
export const TORCH_BUILDS: Readonly<Record<TorchBuild, TorchBuildSpec>> = {
  cu130: {
    lock: 'requirements.lock',
    keyLock: 'lock.26236627',
    overrides: null,
    pins: null,
    torchIndex: 'https://download.pytorch.org/whl/cu130',
    verify: 'cuda',
    verifyLabel: `${DEVICE_CHECK}CUDA ${ONE_OPERATION}`,
    disk: { packages: 4.5, download: 2.5 },
  },
  cu126: {
    lock: 'requirements.cu126.lock',
    keyLock: 'lock.36575bbb',
    overrides: join('torch-overrides', 'cu126.txt'),
    pins: null,
    torchIndex: 'https://download.pytorch.org/whl/cu126',
    verify: 'cuda',
    verifyLabel: `${DEVICE_CHECK}CUDA ${ONE_OPERATION}`,
    disk: { packages: 4.5, download: 2.5 },
  },
  rocm: {
    lock: 'requirements.rocm.lock',
    keyLock: 'lock.35c2ea27',
    overrides: join('torch-overrides', 'rocm.txt'),
    pins: { from: 'requirements.xpu.lock', why: "AMD's index carries no upload dates" },
    torchIndex: 'https://stable.repo.amd.com/rocm/whl-next/',
    verify: 'hip',
    verifyLabel: `${DEVICE_CHECK}ROCm ${ONE_OPERATION}`,
    disk: { packages: 14, download: 12 },
  },
  xpu: {
    lock: 'requirements.xpu.lock',
    keyLock: 'lock.5285822f',
    overrides: join('torch-overrides', 'xpu.txt'),
    pins: null,
    torchIndex: 'https://download.pytorch.org/whl/xpu',
    verify: 'xpu',
    verifyLabel: `${DEVICE_CHECK}XPU ${ONE_OPERATION}`,
    disk: { packages: 5, download: 3 },
  },
  cpu: {
    lock: 'requirements.cpu.lock',
    keyLock: 'lock.0c2524df',
    overrides: join('torch-overrides', 'cpu.txt'),
    pins: null,
    torchIndex: 'https://download.pytorch.org/whl/cpu',
    verify: 'none',
    verifyLabel: 'check torch (processor build)',
    disk: { packages: 2, download: 1 },
  },
};

/**
 * Run by the venv Python: imports torch and prints one JSON line. For a build with a device it looks for that device, prints
 * its name and total memory and runs one tiny operation on it. Torch seeing no device, or failing that operation, leaves
 * `device` null (the engine then runs on the processor); it is never an error.
 */
export const verifyScript = (
  kind: VerifyKind,
): string => `import importlib.metadata as md, json, sys
import torch
KIND = ${JSON.stringify(kind)}
def v(name):
    try: return md.version(name)
    except md.PackageNotFoundError: return None
names = ("torchvision", "comfy-kitchen", "comfy-aimdo", "transparent-background", "numpy")
report = {"python": sys.version.split()[0], "torch": torch.__version__,
    "cuda": torch.version.cuda, "hip": getattr(torch.version, "hip", None),
    "packages": {n: v(n) for n in names}, "device": None}
try:
    api = None
    if KIND in ("cuda", "hip") and torch.cuda.is_available():
        api, handle = torch.cuda, "cuda:0"
    elif KIND == "xpu" and hasattr(torch, "xpu") and torch.xpu.is_available():
        api, handle = torch.xpu, "xpu:0"
    if api is not None:
        props = api.get_device_properties(0)
        torch.ones(8, device=handle).sum().item()
        report["device"] = {"kind": KIND, "name": props.name, "totalMb": props.total_memory // (1024 * 1024)}
except Exception as error:
    report["deviceError"] = str(error)[:300]
print(json.dumps(report))`;

/** Tracked files copied from the app's resources into the engine home. */
export const RESOURCE_FILES = [
  'requirements.in',
  'requirements.lock',
  ...Object.values(TORCH_BUILDS).flatMap((build) =>
    build.overrides === null ? [] : [build.lock, build.overrides],
  ),
  ...Object.values(TORCH_BUILDS).map((build) => wheelListFile(build.lock)),
  PYTHON_ARCHIVE_FILE,
  'build-constraints.txt',
  'launch.py',
  'model-paths.template.yaml',
] as const;

/** The tracked folder copied recursively; `__pycache__` and `tests` stay behind. */
export const RESOURCE_DIR = join('custom_nodes', 'onart_ops');

/** Files that must exist in the resources (a build's own lock and file list are checked by the lock step). */
export const REQUIRED_RESOURCES = [
  PINS_FILE,
  PYTHON_ARCHIVE_FILE,
  'requirements.in',
  'build-constraints.txt',
  'launch.py',
  'model-paths.template.yaml',
  join(RESOURCE_DIR, '__init__.py'),
] as const;
