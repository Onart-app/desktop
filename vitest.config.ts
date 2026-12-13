import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';

import { configDefaults, defineConfig } from 'vitest/config';

import { dropGitEnv, GIT_CEILING_VARIABLE } from './scripts/harness/clean-env.ts';

const WORKSPACE_FOLDERS = ['packages', 'apps', 'adapters'];
const REPO = import.meta.dirname;

// A test run started under a git hook (or any git command) must not carry its repository in its environment: workers
// inherit this process's, and a test's git «in a temp folder» would write into the real one.
dropGitEnv(process.env);

/**
 * The hang detectors of every project: a test or a hook that runs 30 s is stuck, not slow, and the helper waits of the
 * tests (`@onart/contracts/testing`) give up before it, so a failure names what it waited for. A test over a
 * second is listed as slow. Vitest hands the root's `test` options on only to inline projects, so every project below is
 * one and spreads them (a package's own config file is extended, not loaded as a project).
 */
const HANG_DETECTORS = {
  testTimeout: 30_000,
  hookTimeout: 30_000,
  slowTestThreshold: 1000,
} as const;

/**
 * The workers one test run may start (at least one). A gate that runs steps side by side tells a step its share: the threads it was granted
 * (`SHIP_CPUS`), the slots it holds and the slots in all (`SHIP_SLOTS_HELD`, `SHIP_SLOTS_TOTAL`). A step that holds every
 * slot is alone and takes three quarters of the CPUs (12 of 16: 145 s against 167 s, peak RAM 23 GB); any other step takes
 * the threads it was granted; a run outside the gate takes the CPUs divided by 2.
 */
const workersOf = (cpus: number): number => {
  const total = Number(process.env.SHIP_SLOTS_TOTAL);
  const held = Number(process.env.SHIP_SLOTS_HELD);
  const granted = Number(process.env.SHIP_CPUS);
  const slots = Number.isInteger(total) && total > 0 ? total : 2;
  if (held >= slots) {
    return Math.max(1, Math.floor((cpus * 3) / 4));
  }
  return Number.isInteger(granted) && granted > 0 ? granted : Math.max(1, Math.floor(cpus / slots));
};

/**
 * What one test run may take of the machine, so that the gate's slots running at once fit in RAM
 * beside the studio and the user's programs. `maxWorkers`: its share of the CPUs (vitest's default is every CPU but one; `workersOf`).
 * `vmMemoryLimit`: the heap at which a worker of the SPA's `vmThreads` pool is replaced; those workers are threads of the
 * runner's own process and keep every file's world until then, and the default limit is the machine's RAM divided by the
 * workers (a run measured 21 GB at 8 workers, 8 GB at 1 GB). Every project spreads it with `HANG_DETECTORS`: projects with
 * different bounds are refused, and a package's own config does not inherit the root's.
 */
const RUN_BOUND = {
  maxWorkers: workersOf(availableParallelism()),
  vmMemoryLimit: '1GB',
} as const;

/**
 * Where every test's temp files go (`os.tmpdir()` reads TEMP, TMP or TMPDIR): `.cache/tmp/vitest`, its own folder under the
 * shared `.cache/tmp`, which the cache's cleanup trims. The folder is made when the config
 * loads, so a bare `pnpm exec vitest` gets it too. The gate's own steps keep `.cache/tmp`.
 */
const TEST_TEMP = join(REPO, '.cache', 'tmp', 'vitest');
mkdirSync(TEST_TEMP, { recursive: true });
// The temp folder lies inside the repository, so a git run in a folder never inited would walk up and find the real one
// with no `GIT_*` at all: git stops climbing at this directory, as its real path (a linked tree or a junction resolves
// as git resolves it).
const TEST_ENV = {
  TEMP: TEST_TEMP,
  TMP: TEST_TEMP,
  TMPDIR: TEST_TEMP,
  [GIT_CEILING_VARIABLE]: realpathSync.native(TEST_TEMP),
} as const;

/**
 * The setup file of every Node project (not the SPA's, which binds nothing): a test binds loopback only, because
 * Windows Firewall asks the user once per `node.exe` path (one per worktree) at any other bind. It runs inside
 * each worker, where the sockets are made.
 */
const LOOPBACK_GUARD = join(REPO, 'scripts', 'testing', 'loopback-guard.ts');
/**
 * The setup file of the same projects: a test never writes into the repository's real engines folder (the user's engine and his
 * llama.cpp builds); a write is refused in the test that makes it and fails its file.
 */
const ENGINES_GUARD = join(REPO, 'scripts', 'checks', 'engines-untouched-setup.ts');
/**
 * The setup file of the same projects: a test never reaches a host but loopback. It lists the hosts a test reaches (report mode,
 * the default) or fails the test naming the host (`ONART_TEST_NETWORK=fail`).
 */
const OUTBOUND_GUARD = join(REPO, 'scripts', 'testing', 'outbound-guard.ts');
const WEB_PROJECT = '@onart/web';

/**
 * The projects whose workers are reused across files (`isolate: false`): the pure ones, whose tests start no process, bind no
 * port and change no process-wide state (core does no I/O), so a file sees only what it imports. Reusing a worker saves its
 * spawn and the re-import of the shared modules (the full run took 142 s instead of 156 s, ~9 %; these projects alone took
 * 8 s instead of 17 s). These projects mock no module of ours: the shared module cache keeps what an earlier file loaded, so
 * a mock would reach a file only when no earlier file had imported the module. A project that spawns, listens or sets
 * `process.env` does not belong here (`SPLIT_PROJECTS` shares a worker among such a project's other files); the SPA's
 * `isolate: false` fails (its own config), and `pool: 'threads'` on the Node projects saved under 3 % and broke two server
 * tests, so it is not used.
 */
const SHARED_WORKER_PROJECTS: ReadonlySet<string> = new Set([
  '@onart/contracts',
  '@onart/core',
  '@onart/comfy-template',
  '@onart/qwen-image-2-1',
  '@onart/stub',
]);

/**
 * The projects split in two by what each test file touches: the files that touch the process run in workers of their own,
 * the rest share one worker as the pure projects do. Each such package's own `vitest.config.ts` is a container of the two
 * (`splitByWorker`), listed here by its path; the gate's `--project <package>` selects both halves, since a container's name
 * selects its projects. With one worker the CLI's files took 80-110 s isolated and 32-37 s split, infra's 142-148 s and 66-72 s,
 * the server's 390-405 s and 199-226 s; most of their time was the import of the same modules in every fresh worker.
 */
const SPLIT_PROJECTS: ReadonlySet<string> = new Set([
  '@onart/cli',
  '@onart/shell',
  '@onart/infra',
  '@onart/server',
]);

/**
 * What marks a test file as touching the process, read from its own text: a child process, process-wide state (the
 * environment, the working folder, exit and signal handlers, argv, the standard streams, globals), a module mock, a spy,
 * fake timers, or a server it starts itself. A file that only calls a helper's loopback server on port 0 and closes it
 * in its own hooks (the CLI's fake studio) leaves nothing behind for the next file, so it shares the worker.
 */
const TOUCHES_THE_PROCESS =
  /child_process|\bspawn|execFile|\bfork\(|process\.(?:env|chdir|exit|on|once|argv|std\w+)|\bvi\.(?:mock|doMock|stubEnv|stubGlobal|spyOn|useFakeTimers)|globalThis|\.listen\(|createServer|\bserve\(|claimTestPort/;

/**
 * The container config of a package in `SPLIT_PROJECTS`, its own `vitest.config.ts` being
 * `export default splitByWorker(import.meta.dirname)`: one project for the test files under `src` that touch the process
 * (`TOUCHES_THE_PROCESS`), each file in a worker of its own, and one for the rest in a shared worker. The two are named
 * after the package, «<package> (own worker)» and «<package> (shared worker)». `extra.globalSetup` is the package's own global
 * setup, run for both halves.
 */
export const splitByWorker = (root: string, extra: { globalSetup?: string[] } = {}) => {
  const { name } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
    name: string;
  };
  const alone = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.test.ts'))
    .map((file) => `src/${file.replaceAll('\\', '/')}`)
    .filter((file) => TOUCHES_THE_PROCESS.test(readFileSync(join(root, file), 'utf8')));
  const own = { extends: true, test: { name: 'own worker', include: alone, ...extra } };
  const shared = {
    extends: true,
    test: {
      name: 'shared worker',
      exclude: [...configDefaults.exclude, ...alone],
      isolate: false,
      ...extra,
    },
  };
  return defineConfig({
    test: {
      ...HANG_DETECTORS,
      ...RUN_BOUND,
      env: TEST_ENV,
      name,
      root,
      setupFiles: [LOOPBACK_GUARD, OUTBOUND_GUARD, ENGINES_GUARD],
      projects: alone.length === 0 ? [shared] : [own, shared],
    },
  });
};

/** Every workspace package as a project named after its package.json. */
const packageProjects = () =>
  WORKSPACE_FOLDERS.flatMap((folder) =>
    readdirSync(join(REPO, folder), { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isDirectory() && existsSync(join(REPO, folder, entry.name, 'package.json')),
      )
      .map((entry) => {
        const root = join(REPO, folder, entry.name);
        const own = join(root, 'vitest.config.ts');
        const { name } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
          name: string;
        };
        if (SPLIT_PROJECTS.has(name)) {
          return own;
        }
        return {
          extends: existsSync(own) ? own : true,
          test: {
            ...HANG_DETECTORS,
            ...RUN_BOUND,
            env: TEST_ENV,
            name,
            root,
            setupFiles: name === WEB_PROJECT ? [] : [LOOPBACK_GUARD, OUTBOUND_GUARD, ENGINES_GUARD],
            ...(SHARED_WORKER_PROJECTS.has(name) ? { isolate: false } : {}),
          },
        };
      }),
  );

/**
 * The folder of vitest's module cache for this run. By default every run of a tree shares `node_modules/.vitest-cache`, and a
 * run that finds the lockfile changed since the cache was written removes the whole folder at its start
 * (`ensureCacheIntegrity` in vitest's `cli-api` chunk); the gate's runs start together, so several removed one folder at once and
 * failed with ENOTEMPTY. A run's folder is named after its own `--project` filters (`all` with none) and `related` for `vitest related`, so runs of different
 * projects share nothing. Bound: one folder per distinct filter, under `.cache/vitest/` (ignored by git), each holding the
 * transforms of that project's modules only and removed by a run whose lockfile changed.
 */
const cacheFolderOf = (argv: readonly string[]): string => {
  const filters = argv.flatMap((arg, at) => {
    if (arg.startsWith('--project=')) return [arg.slice('--project='.length)];
    const next = argv[at + 1];
    return arg === '--project' && next !== undefined ? [next] : [];
  });
  // `vitest related` and `vitest run` of one project run side by side in the gate: they get folders of their own too
  const command = argv.includes('related') ? ['related'] : [];
  const name = [...(filters.length === 0 ? ['all'] : filters.toSorted()), ...command].join('+');
  return join(REPO, '.cache', 'vitest', name.replaceAll(/[^\w.+-]/g, '_'));
};

/**
 * One run for every workspace package (each a project named after its package.json) and
 * the repo's own scripts.
 */
export default defineConfig({
  test: {
    ...HANG_DETECTORS,
    ...RUN_BOUND,
    env: TEST_ENV,
    fsModuleCachePath: cacheFolderOf(process.argv),
    // `vitest run --changed HEAD` reruns everything when one of these changes: vitest's own defaults
    // (every package.json, the vitest/vite configs) plus what no import shows - the lockfile, the type-check settings
    // and the fallow config, which tests read from disk.
    forceRerunTriggers: [
      ...configDefaults.forceRerunTriggers,
      '**/pnpm-lock.yaml',
      '**/tsconfig*.json',
      '**/.fallowrc.jsonc',
    ],
    projects: [
      ...packageProjects(),
      {
        extends: true,
        test: {
          name: 'repo',
          include: ['scripts/**/*.test.ts'],
          setupFiles: [LOOPBACK_GUARD, OUTBOUND_GUARD, ENGINES_GUARD],
        },
      },
    ],
  },
});
