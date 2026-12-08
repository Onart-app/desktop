/**
 * The command line of `scripts/engine-install.ts`: flags, the header, the
 * printing of step events and the exit code. The work itself is the library
 * `packages/infra/src/engine/install/` (`installEngine`); a test drives this with a fake
 * runner, so the `--dry-run` text is pinned (`cli.test.ts`).
 */
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import {
  chooseUvCache,
  driveOf,
  installEngine,
} from '../../packages/infra/src/engine/install/index.ts';

import { makeDirectActFiles } from '../../packages/infra/src/models/direct-act-files.ts';

import { recordFiles } from './record-files.ts';

import type {
  InstallOptions,
  InstallStepEvent,
  RunCommand,
} from '../../packages/infra/src/engine/install/index.ts';

const COMMAND = 'node scripts/engine-install.ts';
const USAGE = `${COMMAND} [--dry-run] [--home <folder>] | --record-files`;

/** What the CLI needs from the machine; tests pass fakes. */
export interface CliDeps {
  /**
   * The repo root: the engine home is `<repo>\engines\comfy` unless `--home` names another; `<repo>\engines\comfy` is always
   * the resources (the tracked engine files).
   */
  readonly repoDir: string;
  readonly platform: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The command runner (the real one, or a fake). */
  readonly run: RunCommand;
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
  /** Overrides for tests; the library defaults to the real machine. */
  readonly library?: Partial<
    Pick<InstallOptions, 'freeSpace' | 'userHome' | 'systemDrive' | 'processAlive' | 'files'>
  >;
  /** The archives' fetch of `--record-files` (default `nodeFetch`); a test brings a fake. */
  readonly fetch?: typeof fetch;
}

/** Prints the events as the script always did: `- heading`, then indented notes. */
const printer =
  (out: (line: string) => void) =>
  (event: InstallStepEvent): void => {
    if (event.state !== 'running' || event.uv !== undefined) return; // `echoing` printed uv's line
    if (event.line !== undefined) out(`  ${event.line}`);
    else if (event.step !== 'preflight') out(`- ${event.label}`);
  };

/** A runner that also prints what a change command writes (uv's and git's own output). */
const echoing =
  (run: RunCommand, out: (line: string) => void): RunCommand =>
  (spec) =>
    run({
      ...spec,
      ...(spec.onLine === undefined
        ? {}
        : {
            onLine: (stream, line) => {
              out(line);
              spec.onLine?.(stream, line);
            },
          }),
    });

/** `--record-files`: writes the file lists of the pinned sources and their archives' facts (see `record-files.ts`). */
const record = async (resources: string, deps: CliDeps): Promise<number> => {
  const files = await recordFiles({
    resources,
    work: join(deps.repoDir, '.cache', 'engine-pins'),
    env: deps.env,
    run: deps.run,
    out: deps.out,
    ...(deps.fetch === undefined ? {} : { fetch: deps.fetch }),
  });
  deps.out(`recorded ${String(files)} files`);
  return 0;
};

/** The install (or its `--dry-run`) into `home`, the tracked files taken from `resources`. */
const install = async (
  flags: { readonly dryRun: boolean; readonly home: string | undefined },
  resources: string,
  deps: CliDeps,
): Promise<number> => {
  const home = flags.home === undefined ? resources : resolve(flags.home);
  const systemDrive = (deps.library?.systemDrive ?? deps.env.SystemDrive ?? 'C:').toUpperCase();
  const uvCache = chooseUvCache(deps.env.UV_CACHE_DIR, home, systemDrive);
  const link = driveOf(home) === driveOf(uvCache.dir) ? 'hardlink' : 'copy';
  deps.out(`engine-install${flags.dryRun ? ' --dry-run: nothing is written' : ''}`);
  deps.out(`  home ${home}`);
  deps.out(`  uv cache ${uvCache.dir} (from ${uvCache.source}, ${link})`);
  await installEngine({
    home,
    resources,
    uvCacheDir: uvCache.dir,
    onStep: printer(deps.out),
    run: echoing(deps.run, deps.out),
    dryRun: flags.dryRun,
    env: deps.env,
    // no studio runs here, so no chain: the archives come straight through the same downloader
    files: makeDirectActFiles(),
    ...deps.library,
  });
  deps.out(flags.dryRun ? 'dry run done: nothing was changed' : 'engine installed');
  return 0;
};

/** Runs the CLI; returns the exit code (0 done, 1 refused or failed). */
export const runCli = async (argv: readonly string[], deps: CliDeps): Promise<number> => {
  try {
    const { values } = parseArgs({
      args: [...argv],
      options: {
        'dry-run': { type: 'boolean', default: false },
        home: { type: 'string' },
        'record-files': { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
    if (values.help) {
      deps.out(USAGE);
      return 0;
    }
    if (deps.platform !== 'win32') throw new Error('run it with Windows node');
    const resources = join(deps.repoDir, 'engines', 'comfy');
    return values['record-files']
      ? await record(resources, deps)
      : await install({ dryRun: values['dry-run'], home: values.home }, resources, deps);
  } catch (error) {
    deps.err(`engine-install: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
};
