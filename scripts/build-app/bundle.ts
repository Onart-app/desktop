/**
 * The two builds of the release bundle: the server and launcher through rolldown,
 * the SPA through Vite. Neither is a dependency of the repo root, so both are found through
 * the tool that owns them: Vite from `apps/web`, rolldown from Vite (pinned: rolldown 1.2.14
 * comes with Vite 8, no new dependency).
 */
import { spawnSync } from 'node:child_process';
import { cpSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { BUNDLE_OPTIONS, SHELL_BUNDLE_OPTIONS, SHELL_DEFINES } from './plan.ts';

import type { BuildPlan } from './plan.ts';

/** The pinned rolldown release; a different one stops the build until the pin moves. */
const ROLLDOWN_VERSION = '1.2.14';

/** The slice of rolldown's API this script uses. */
interface Rolldown {
  readonly VERSION: string;
  readonly rolldown: (options: {
    readonly input: Readonly<Record<string, string>>;
    readonly cwd: string;
    readonly platform: 'node';
    readonly external: readonly string[];
    readonly transform?: { readonly define: Readonly<Record<string, string>> };
    readonly logLevel: 'warn';
  }) => Promise<{
    write(output: Record<string, unknown>): Promise<{ output: readonly { fileName: string }[] }>;
    close(): Promise<void>;
  }>;
}

/** Loads the rolldown that Vite brought (the one in the tree), checking its version. */
const loadRolldown = async (repoDir: string): Promise<Rolldown> => {
  const fromWeb = createRequire(join(repoDir, 'apps', 'web', 'package.json'));
  const vite = realpathSync(fromWeb.resolve('vite/package.json'));
  const entry = createRequire(vite).resolve('rolldown');
  const loaded = (await import(pathToFileURL(entry).href)) as Rolldown;
  if (loaded.VERSION !== ROLLDOWN_VERSION) {
    throw new Error(
      `rolldown ${loaded.VERSION} is in the tree, but the build pins ${ROLLDOWN_VERSION}`,
    );
  }
  return loaded;
};

/**
 * Bundles `main` and `launcher` into `<out>/server/`: the file names the runtime layout
 * expects, shared code in `chunk-*.mjs` beside them. Returns the written file names.
 */
export const bundleServer = async (plan: BuildPlan): Promise<string[]> => {
  const { rolldown } = await loadRolldown(plan.repoDir);
  const build = await rolldown({
    input: Object.fromEntries(plan.entries.map((entry) => [entry.name, entry.input])),
    cwd: plan.repoDir,
    platform: BUNDLE_OPTIONS.platform,
    external: BUNDLE_OPTIONS.external,
    logLevel: 'warn',
  });
  try {
    const written = await build.write({ ...BUNDLE_OPTIONS.output, dir: plan.bundleDir });
    return written.output.map((chunk) => chunk.fileName);
  } finally {
    await build.close();
  }
};

/**
 * Bundles the shell into `<out>/shell/`: the main process as `main.mjs` (ESM) and the preload as
 * `preload.cjs` (CJS), two builds, `electron` external in both. `define` replaces the build constants
 * ({@link SHELL_DEFINES}): the release by default. Returns the written file names.
 */
export const bundleShell = async (
  plan: BuildPlan,
  define: Readonly<Record<string, string>> = SHELL_DEFINES.release,
): Promise<string[]> => {
  const { rolldown } = await loadRolldown(plan.repoDir);
  const written: string[] = [];
  for (const [entry, format] of [
    [plan.shell.main, SHELL_BUNDLE_OPTIONS.main],
    [plan.shell.preload, SHELL_BUNDLE_OPTIONS.preload],
  ] as const) {
    const build = await rolldown({
      input: { [entry.name]: entry.input },
      cwd: plan.repoDir,
      platform: SHELL_BUNDLE_OPTIONS.platform,
      external: SHELL_BUNDLE_OPTIONS.external,
      transform: { define },
      logLevel: 'warn',
    });
    try {
      const result = await build.write({
        ...SHELL_BUNDLE_OPTIONS.common,
        ...format,
        dir: plan.shell.dir,
      });
      written.push(...result.output.map((chunk) => chunk.fileName));
    } finally {
      await build.close();
    }
  }
  // The pages the shell draws itself set their text in the studio's Inter, read from `<shell>/fonts` (never the network).
  cpSync(plan.shell.fonts.from, plan.shell.fonts.to, { recursive: true });
  written.push('fonts');
  return written;
};

/** The JS entry of `vite`, read from its package.json (no `.cmd` shim, no shell). */
const viteBin = (repoDir: string): string => {
  const dir = join(repoDir, 'apps', 'web', 'node_modules', 'vite');
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    bin?: string | Record<string, string>;
  };
  const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.vite;
  if (bin === undefined) throw new Error('vite has no bin');
  return join(dir, bin);
};

/**
 * Builds the SPA straight into `<out>/web/dist` (the folder is emptied first): `apps/web/dist`,
 * which the user's studio serves, is never touched.
 */
export const buildWeb = (plan: BuildPlan): void => {
  const result = spawnSync(
    process.execPath,
    [
      viteBin(plan.repoDir),
      'build',
      '--outDir',
      plan.webDist,
      '--emptyOutDir',
      '--logLevel',
      'warn',
    ],
    { cwd: join(plan.repoDir, 'apps', 'web'), stdio: 'inherit' },
  );
  if (result.status !== 0) {
    throw new Error(`vite build failed (${String(result.status ?? result.error)})`);
  }
};
