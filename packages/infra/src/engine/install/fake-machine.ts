/**
 * A fake machine for the installer's tests: a {@link RunCommand} that answers git, uv and
 * the venv Python from a small model of the real ones and makes only the file changes they
 * would make, inside the folders the test gives. It never starts a process. Used by
 * `install-engine.test.ts` and `scripts/engine-install/cli.test.ts`; not part of the API.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { AppError, DEFAULT_TORCH_BUILD, TORCH_BUILD_IDS } from '@onart/contracts';

import { engineLayout } from './layout.ts';
import { FAKE_COMFY_TAG, FAKE_PINS, fakeFetch, fakePinFiles } from './fake-archive.ts';
import { PYTHON_VERSION, RESOURCE_DIR, TORCH_BUILDS } from './pins.ts';
import { writeInstallRecord } from './record.ts';
import { strippedPath, readTarGz } from './tar-entries.ts';
import { trackedFiles } from './tracked.ts';

import type { TorchBuild, TorchDevice } from '@onart/contracts';
import type { CaptureNodeList } from './node-list.ts';
import type { RawObjectInfo } from './object-info.ts';
import type {
  CommandResult,
  CommandSpec,
  InstallOptions,
  InstallStepEvent,
  RunCommand,
} from './types.ts';

/** One command the fake received. */
export interface FakeCall {
  /** A short name: `git init`, `git checkout`, `uv pip sync`, `python -I`, … */
  readonly key: string;
  readonly spec: CommandSpec;
}

/** How the fake machine behaves; the defaults are a healthy machine. */
export interface FakeMachineOptions {
  readonly uvBanner?: string | null;
  /** False: no `uv` (or `git`) is on PATH, so a command named by its bare name cannot start; a full path still does. */
  readonly onPath?: boolean;
  /** What the torch check prints, whole (default: a healthy report for the kind of device it was asked for). */
  readonly torch?: Record<string, unknown>;
  /** The device the torch check finds (default: a fake GPU of the asked kind); `null`: torch sees none. */
  readonly device?: TorchDevice | null | undefined;
  /** The Python version an existing venv reports (default the pinned one). */
  readonly venvVersion?: string;
  /** Command keys that fail with this exit code (read at each run, so a getter can follow a live switch; undefined: healthy). */
  readonly failing?: Readonly<Record<string, number | undefined>>;
  /** What a failing command prints on stderr (default: its key and «failed»); read at each run. */
  readonly failureOutput?: Readonly<Record<string, string | undefined>>;
  /** A command key that never ends until the command's signal aborts. */
  readonly hangOn?: string;
  /** Runs before the command with this key; may throw or look at the disk. */
  readonly before?: Readonly<Record<string, (spec: CommandSpec) => void | Promise<void>>>;
}

const OK: CommandResult = { code: 0, stdout: '', stderr: '' };

/** Writes `text` to `file`, its folders made. */
const putFile = (file: string, text: string): void => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};

/** The device a healthy fake machine finds for a torch check of `kind`: none for the processor build. */
const fakeDevice = (kind: string): TorchDevice | null =>
  kind === 'none'
    ? null
    : { kind: kind === 'hip' || kind === 'xpu' ? kind : 'cuda', name: 'Fake GPU', totalMb: 24_576 };

/** The report the venv Python prints for the check script `script` (its `KIND` line names what it looks for). */
const torchReport = (script: string, options: FakeMachineOptions): Record<string, unknown> => {
  const kind = /^KIND = "(\w+)"$/m.exec(script)?.[1] ?? 'cuda';
  return {
    python: PYTHON_VERSION,
    torch: '2.10.0+fake',
    device: options.device === undefined ? fakeDevice(kind) : options.device,
  };
};

/** The short name of a command, so tests can compare the order of what ran. */
const commandKey = (command: string, args: readonly string[]): string => {
  const name = command.toLowerCase();
  if (name.endsWith('python.exe')) return 'python -I';
  if (name.endsWith('tar.exe')) return 'tar -x';
  const tool = name.endsWith('uv.exe') ? 'uv' : command;
  const two = args[0] === 'pip' || args[0] === 'python';
  return `${tool} ${args.slice(0, two ? 2 : 1).join(' ')}`;
};

/** With no `uv` or `git` on PATH a command named by its bare name cannot start, as the real runner rejects it. */
const notOnPath = (options: FakeMachineOptions, spec: CommandSpec): void => {
  if (options.onPath === false && (spec.command === 'uv' || spec.command === 'git')) {
    throw new AppError(
      'ENGINE_FAILED',
      `${spec.command} did not start: spawn ${spec.command} ENOENT`,
      { details: { kind: 'other', command: spec.command } },
    );
  }
};

/** The fake runner, what it saw and what it killed. */
export interface FakeMachine {
  readonly run: RunCommand;
  readonly calls: FakeCall[];
  /** Keys of the hanging commands an abort stopped. */
  readonly stopped: string[];
  /** Resolves when the command named by `hangOn` has started to hang: a signal to wait on instead of a poll. */
  readonly hanging: Promise<void>;
}

type Answer = (spec: CommandSpec) => CommandResult | Promise<CommandResult>;

/** What each command key does to the disk, in the folder the command runs in (the engine home), and prints (the healthy behaviour). */
const handlers = (options: FakeMachineOptions): Record<string, Answer> => {
  const banner = (value: string | null | undefined, fallback: string): CommandResult =>
    value === null ? { ...OK, code: 1 } : { ...OK, stdout: `${value ?? fallback}\n` };
  const make = (folder: string): CommandResult => {
    mkdirSync(folder, { recursive: true });
    return OK;
  };
  const write = (file: string, text: string): CommandResult => {
    putFile(file, text);
    return OK;
  };
  return {
    'uv --version': () => banner(options.uvBanner, 'uv 0.11.23 (fake 2026-06-19)'),
    // `tar -xzf <archive> -C <into> --strip-components=1`: the files of the archive, its top folder stripped
    'tar -x': async (spec) => {
      const into = spec.args[spec.args.indexOf('-C') + 1] ?? '';
      for (const entry of await readTarGz(spec.args[1] ?? '', true)) {
        const path = strippedPath(entry);
        if (path !== undefined && entry.kind === 'file') {
          putFile(join(into, ...path.split('/')), entry.data?.toString('utf8') ?? '');
        }
      }
      return OK;
    },
    'uv python install': (spec) => {
      spec.onLine?.(
        'stderr',
        `Downloading cpython-${PYTHON_VERSION}-windows-x86_64-none (20.0MiB)`,
      );
      return make(
        join(engineLayout(spec.cwd).pythonDir, `cpython-${PYTHON_VERSION}-windows-x86_64-none`),
      );
    },
    'uv venv': (spec) => {
      const layout = engineLayout(spec.cwd);
      const base = join(layout.pythonDir, `cpython-${PYTHON_VERSION}-windows-x86_64-none`);
      write(
        join(layout.venvDir, 'pyvenv.cfg'),
        `home = ${base}\nversion_info = ${PYTHON_VERSION}\n`,
      );
      return write(layout.venvPython, 'fake');
    },
    // the lock `-o` names: the build's own, in the home; the constraints file it was given is copied under the mark
    'uv pip compile': (spec) => {
      const at = spec.args.indexOf('--constraint');
      const constraints =
        at < 0 ? '' : readFileSync(join(spec.cwd, spec.args[at + 1] ?? ''), 'utf8');
      return write(
        join(spec.cwd, spec.args[spec.args.indexOf('-o') + 1] ?? ''),
        `# compiled by the fake\n${constraints}`,
      );
    },
    'uv pip sync': (spec) => {
      // every start line comes first, as uv prints them; the small file ends before the big one
      for (const line of [
        'Resolved 93 packages in 120ms',
        'Downloading torch (1.0GiB)',
        'Downloading numpy (10.0MiB)',
        'Downloaded numpy',
        'Downloaded torch',
        'Prepared 93 packages in 4s',
      ]) {
        spec.onLine?.('stderr', line);
      }
      spec.onLine?.('stderr', 'Installed 93 packages in 2s');
      return OK;
    },
    'python -I': (spec) =>
      spec.args[2]?.startsWith('import sys') === true
        ? { ...OK, stdout: `${options.venvVersion ?? PYTHON_VERSION}\n` }
        : {
            ...OK,
            stdout: JSON.stringify(options.torch ?? torchReport(spec.args[2] ?? '', options)),
          },
  };
};

/** Builds a fake machine: it follows the folder each command runs in, so one machine serves any engine home. */
export const makeFakeMachine = (options: FakeMachineOptions = {}): FakeMachine => {
  const calls: FakeCall[] = [];
  const stopped: string[] = [];
  const answers = handlers(options);
  let startedHanging: () => void = () => undefined;
  const hanging = new Promise<void>((resolve) => {
    startedHanging = resolve;
  });

  const hang = (key: string, spec: CommandSpec): Promise<CommandResult> =>
    new Promise((_resolve, reject) => {
      startedHanging();
      const stop = (): void => {
        stopped.push(key);
        reject(new AppError('CANCELLED', `${key} was stopped`));
      };
      if (spec.signal?.aborted === true) stop();
      else spec.signal?.addEventListener('abort', stop, { once: true });
    });

  const run: RunCommand = async (spec) => {
    const key = commandKey(spec.command, spec.args);
    calls.push({ key, spec });
    notOnPath(options, spec);
    await options.before?.[key]?.(spec);
    if (options.hangOn === key) return hang(key, spec);
    const failure = options.failing?.[key];
    if (failure !== undefined) {
      return { code: failure, stdout: '', stderr: options.failureOutput?.[key] ?? `${key} failed` };
    }
    return answers[key]?.(spec) ?? OK;
  };
  return { run, calls, stopped, hanging };
};

/** An install as a test runs it: the options, the fake machine under them and the steps reported so far. */
export interface FakeInstall {
  readonly machine: FakeMachine;
  readonly events: InstallStepEvent[];
  readonly options: InstallOptions;
}

/** What the fake engine answers to `/object_info`: a few classes, the GGUF loader among them. */
const FAKE_OBJECT_INFO: RawObjectInfo = {
  KSampler: { input: { required: { seed: ['INT'] } }, output: ['LATENT'] },
  UnetLoaderGGUF: { input: { required: { unet_name: [['a.gguf']] } }, output: ['MODEL'] },
};

/** A capture that never starts a process: the fake engine answers {@link FAKE_OBJECT_INFO}. */
export const fakeNodeListCapture: CaptureNodeList = () =>
  Promise.resolve({ comfyui: '0.40.0', objectInfo: FAKE_OBJECT_INFO });

/** Room the fake disk reports free, in bytes. */
const FAKE_FREE_SPACE = 500 * 1024 ** 3;

/**
 * Everything `installEngine` needs for `box` over a fake machine (for `overrides.home` when it names another home);
 * `overrides` win. A healthy PC with room to spare, no process alive, nothing but the system folders on the path.
 */
export const fakeInstall = (
  box: Sandbox,
  machineOptions: FakeMachineOptions = {},
  overrides: Partial<InstallOptions> = {},
): FakeInstall => {
  const machine = makeFakeMachine(machineOptions);
  const events: InstallStepEvent[] = [];
  const options: InstallOptions = {
    home: box.home,
    resources: box.resources,
    uvCacheDir: box.uvCache,
    userHome: box.userHome,
    run: machine.run,
    onStep: (event) => events.push(event),
    freeSpace: () => FAKE_FREE_SPACE,
    processAlive: () => false,
    captureNodeList: fakeNodeListCapture,
    fetch: fakeFetch(),
    env: { Path: 'C:\\Windows', VIRTUAL_ENV: 'C:\\somewhere' },
    ...overrides,
  };
  return { machine, events, options };
};

/**
 * Leaves `home` as a finished install does, without running one: the files the engine cannot run without (empty) and the
 * `install.json` that lists them, so `readEngineInstall` reads it as installed. For tests and worlds that need an
 * engine in place and do not exercise the installer. `torch` is what the install's check found (a healthy CUDA machine, by
 * default); the lock is the build's.
 */
export const writeFakeEngineHome = async (
  home: string,
  lockSha256 = 'a'.repeat(64),
  torch: { build: TorchBuild; device: TorchDevice | null } = {
    build: DEFAULT_TORCH_BUILD,
    device: fakeDevice('cuda'),
  },
): Promise<void> => {
  const layout = engineLayout(home);
  const launch = join(home, 'launch.py');
  for (const file of [
    launch,
    join(home, RESOURCE_DIR, '__init__.py'),
    join(layout.comfyDir, 'main.py'),
    layout.venvPython,
    join(layout.venvDir, 'pyvenv.cfg'),
  ]) {
    putFile(file, '');
  }
  await writeInstallRecord(layout.installRecord, {
    source: 'archive',
    comfyui: { tag: FAKE_COMFY_TAG, commit: FAKE_PINS.comfyui.commit },
    packs: FAKE_PINS.packs.map(({ name, commit }) => ({ name, commit })),
    lock: { sha256: lockSha256 },
    files: await trackedFiles(layout),
    torch,
    paths: {
      home,
      python: layout.venvPython,
      launch,
      comfyDir: layout.comfyDir,
      modelPaths: layout.modelPaths,
    },
  });
};

/** The tracked engine files in miniature, as the resources of a test. */
const FIXTURE_FILES: Readonly<Record<string, string>> = {
  'requirements.in': 'torch\nnumpy\nwget\n',
  'requirements.lock': '# lock v1\ntorch==2.10.0 --hash=sha256:aa\n',
  ...Object.fromEntries(
    TORCH_BUILD_IDS.flatMap((build) => {
      const { lock, overrides } = TORCH_BUILDS[build];
      return overrides === null
        ? []
        : [
            [lock, `# ${build} lock v1\ntorch==2.10.0+${build} --hash=sha256:bb\n`],
            [overrides.replaceAll('\\', '/'), `torch==2.10.0+${build}\n`],
          ];
    }),
  ),
  'build-constraints.txt': 'setuptools==80.10.2\n',
  'launch.py': "print('launch')\n",
  'model-paths.template.yaml': "onart:\n  custom_nodes: '{{CUSTOM_NODES}}'\n",
  ...fakePinFiles(),
  'custom_nodes/onart_ops/__init__.py': '# nodes\n',
  'custom_nodes/onart_ops/degrid.py': '# degrid\n',
  'custom_nodes/onart_ops/tests/test_degrid.py': '# not copied\n',
  'custom_nodes/onart_ops/__pycache__/degrid.pyc': 'not copied',
};

/** The folders of one test, in one `engine-install-*` folder of the temp dir (`.cache/tmp`). */
export interface Sandbox {
  readonly root: string;
  /** A repo-like folder holding `engines\comfy` (the home, which is also the resources). */
  readonly repoDir: string;
  /** Tracked engine files, apart from the home (the packaged layout). */
  readonly resources: string;
  readonly home: string;
  readonly uvCache: string;
  /** A stand-in for the user profile folder. */
  readonly userHome: string;
  /** Deletes the sandbox. */
  readonly cleanup: () => Promise<void>;
}

/** Writes the tracked engine files in miniature (the lock, the pins and their file lists, our nodes) into `folder`: the resources of a test or of the test world. */
export const writeFixtureResources = (folder: string): void => {
  for (const [name, text] of Object.entries(FIXTURE_FILES)) {
    putFile(join(folder, ...name.split('/')), text);
  }
};

/** Sandboxes not yet cleaned up: a test that failed before its `afterEach`, or a hook that threw, still leaves nothing. */
const open = new Set<string>();
process.once('exit', () => {
  for (const root of open) {
    rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
});

/**
 * Makes a sandbox with fixture resources in `resources` and in `repoDir\engines\comfy`.
 * Only folders of this sandbox exist; the home itself is created by the install under test.
 */
export const makeSandbox = (): Sandbox => {
  // no shared parent folder: a parallel test's cleanup could remove it between mkdir and mkdtemp
  const root = mkdtempSync(join(tmpdir(), 'engine-install-'));
  open.add(root);
  const repoDir = join(root, 'repo');
  const resources = join(root, 'resources');
  writeFixtureResources(resources);
  writeFixtureResources(join(repoDir, 'engines', 'comfy'));
  const userHome = join(root, 'user');
  mkdirSync(userHome, { recursive: true });
  return {
    root,
    repoDir,
    resources,
    home: join(root, 'engine'),
    uvCache: join(root, 'uv-cache'),
    userHome,
    cleanup: async () => {
      // Windows may still hold a file of a process the test just stopped: retry before giving up
      await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      open.delete(root);
    },
  };
};
