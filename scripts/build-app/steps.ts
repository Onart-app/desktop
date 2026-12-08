/**
 * The disk half of the release bundle script: guards the output folder, copies the
 * migrations, the sharp packages and `node.exe`, writes the marker and checks the result. The
 * decisions (what goes where, what is refused) are in `plan.ts`.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  cpSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, extname, join, relative } from 'node:path';

import { PACKAGED_UV_EXE } from '../../apps/server/src/runtime-layout.ts';
import { UV_PIN } from '../../packages/infra/src/engine/install/pins.ts';
import { VC_RUNTIME_FILES } from '../../packages/infra/src/engine/install/vc-runtime.ts';

import {
  ENGINE_DIR,
  ENGINE_FILES,
  ENGINE_LISTS_DIR,
  NODE_EXE_SHA256,
  OUT_FOLDERS,
  SHARP_PACKAGES,
  SHARP_VERSION,
  isShipped,
  outDirProblem,
  repoPathNeedles,
  requiredFiles,
  storeNodeExe,
} from './plan.ts';

import type { PinnedFile, UvPin } from '../../packages/infra/src/engine/install/pins.ts';
import type { BuildPlan } from './plan.ts';

/** sha256 of a file, streamed (`node.exe` is about 100 MB). */
export const sha256Of = async (file: string): Promise<string> => {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex');
};

/**
 * Checks the output folder against the guards and empties what a previous run left in it: only
 * the folders this script writes ({@link OUT_FOLDERS}), never the folder itself.
 */
export const prepareOutDir = (plan: BuildPlan): void => {
  const exists = existsSync(plan.outDir);
  const problem = outDirProblem(plan.outDir, plan.repoDir, {
    exists,
    empty: exists && readdirSync(plan.outDir).length === 0,
    ours: existsSync(plan.marker.path),
  });
  if (problem !== undefined) throw new Error(problem);
  mkdirSync(plan.outDir, { recursive: true });
  for (const folder of OUT_FOLDERS) {
    rmSync(join(plan.outDir, folder), { recursive: true, force: true });
  }
};

/** Writes `server/runtime-layout.json`: its presence makes the bundle "packaged". */
export const writeMarker = (plan: BuildPlan): void => {
  mkdirSync(plan.bundleDir, { recursive: true });
  writeFileSync(plan.marker.path, plan.marker.content);
};

/** Copies the SQL migrations the database opens with. */
export const copyMigrations = (plan: BuildPlan): void => {
  cpSync(plan.migrations.from, plan.migrations.to, { recursive: true });
};

/**
 * Copies the tracked engine files the installer reads (`RESOURCE_FILES`, `custom_nodes/onart_ops`
 * without its tests and caches) to `<out>/engine`, so a bundled studio can install and sync ComfyUI.
 */
export const copyEngineFiles = (plan: BuildPlan): void => {
  const { from, to } = plan.engine;
  for (const file of ENGINE_FILES) cpSync(join(from, file), join(to, file));
  cpSync(join(from, ENGINE_LISTS_DIR), join(to, ENGINE_LISTS_DIR), { recursive: true });
  cpSync(join(from, ENGINE_DIR), join(to, ENGINE_DIR), {
    recursive: true,
    filter: (source) => !['__pycache__', 'tests', '.pytest_cache'].includes(basename(source)),
  });
};

/**
 * Copies the sharp packages to `<out>/node_modules`. pnpm keeps them in sharp's own virtual
 * `node_modules` (the real folder of the `sharp` link), where its dependencies sit beside it
 * as links, which are followed.
 */
export const copySharp = (plan: BuildPlan): void => {
  // infra is the package that depends on sharp; its link points into pnpm's virtual folder.
  const sharpDir = realpathSync(join(plan.repoDir, 'packages', 'infra', 'node_modules', 'sharp'));
  const manifest = JSON.parse(readFileSync(join(sharpDir, 'package.json'), 'utf8')) as {
    version?: string;
  };
  if (manifest.version !== SHARP_VERSION) {
    throw new Error(
      `sharp ${String(manifest.version)} is installed; the file list is for ${SHARP_VERSION}`,
    );
  }
  const virtualModules = dirname(sharpDir);
  for (const spec of SHARP_PACKAGES) {
    const from = join(virtualModules, ...spec.name.split('/'));
    if (!existsSync(from)) throw new Error(`${spec.name} is missing next to sharp (${from})`);
    cpSync(from, join(plan.nodeModules, ...spec.name.split('/')), {
      recursive: true,
      dereference: true,
      filter: (source) => isShipped(spec, relative(from, source)),
    });
  }
};

/**
 * Copies the pnpm store's `node.exe` of the pinned runtime to `<out>/node/node.exe`, checking
 * its sha256 against {@link NODE_EXE_SHA256} before and after the copy.
 */
export const copyNode = async (plan: BuildPlan, version: string): Promise<void> => {
  const source = storeNodeExe(plan.repoDir, version);
  const expected = NODE_EXE_SHA256[version];
  if (!existsSync(source))
    throw new Error(`node.exe ${version} is not in the pnpm store (${source})`);
  const actual = await sha256Of(source);
  if (actual !== expected)
    throw new Error(
      `node.exe ${version} in the store has sha256 ${actual}, expected ${String(expected)}`,
    );
  mkdirSync(dirname(plan.nodeExe), { recursive: true });
  copyFileSync(source, plan.nodeExe);
  const copied = await sha256Of(plan.nodeExe);
  if (copied !== expected)
    throw new Error(`the copied node.exe has sha256 ${copied}, expected ${expected}`);
};

/** Copies the skill and the command's launcher beside `cli.mjs`; a missing source stops the build. */
export const copyCliFiles = (plan: BuildPlan): void => {
  for (const { from, to } of plan.cliFiles) {
    if (!existsSync(from)) throw new Error(`${from} is missing: the CLI ships with it`);
    copyFileSync(from, to);
  }
};

/**
 * Keeps `source` at `file` only when its bytes hash to the pinned sha256: a copy already there that does is reused, one that
 * does not is fetched again, and bytes that do not match are refused and never written.
 */
export const fetchPinned = async (
  source: PinnedFile,
  file: string,
  fetcher: typeof fetch,
): Promise<void> => {
  if (existsSync(file) && (await sha256Of(file)) === source.sha256) return;
  const response = await fetcher(source.url);
  if (!response.ok) throw new Error(`${source.url} answered ${String(response.status)}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== source.sha256) {
    throw new Error(`${source.url} has sha256 ${actual}, the pin is ${source.sha256}`);
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
};

/**
 * Puts the pinned uv into `<out>/uv`: its zip (kept in the repo's download cache between builds) is fetched by its sha256,
 * `uv.exe` is unpacked from it by Windows' own `tar.exe`, the licence texts of its tag go beside it, and the unpacked exe must
 * answer `--version` with the pinned version. `fetcher` is a parameter so a test serves its own bytes.
 */
export const bundleUv = async (
  plan: BuildPlan,
  pin: UvPin = UV_PIN,
  fetcher: typeof fetch = fetch,
): Promise<void> => {
  const cache = join(plan.uv.cache, `uv-${pin.version}`);
  const zip = join(cache, 'uv.zip');
  await fetchPinned(pin.zip, zip, fetcher);
  mkdirSync(plan.uv.dir, { recursive: true });
  const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  execFileSync(tar, ['-xf', zip, '-C', plan.uv.dir, 'uv.exe'], { stdio: 'pipe' });
  for (const [name, source] of Object.entries(pin.licences)) {
    await fetchPinned(source, join(cache, name), fetcher);
    copyFileSync(join(cache, name), join(plan.uv.dir, name));
  }
  const said = execFileSync(join(plan.outDir, PACKAGED_UV_EXE), ['--version'], {
    encoding: 'utf8',
  });
  if (!said.startsWith(`uv ${pin.version}`)) {
    throw new Error(`the bundled uv says "${said.trim()}", the pin is ${pin.version}`);
  }
};

/**
 * Copies the three Visual C++ runtime DLLs from the build machine's system folder into `<out>/vc`, read-only, so the engine's
 * Python and llama-server can start on a PC that lacks the runtime. A file missing from the system folder stops the build, named.
 */
export const bundleVcRuntime = (plan: BuildPlan): void => {
  const missing = VC_RUNTIME_FILES.filter((name) => !existsSync(join(plan.vc.from, name)));
  if (missing.length > 0) {
    throw new Error(
      `${missing.join(', ')} is missing from ${plan.vc.from}: the runtime ships with the app`,
    );
  }
  mkdirSync(plan.vc.dir, { recursive: true });
  for (const name of VC_RUNTIME_FILES) {
    const to = join(plan.vc.dir, name);
    copyFileSync(join(plan.vc.from, name), to);
    chmodSync(to, 0o444);
  }
};

/** Extensions of the shipped files that are text, so a path in them can be searched. */
const TEXT_EXTENSIONS = new Set([
  '.mjs',
  '.js',
  '.cjs',
  '.json',
  '.html',
  '.css',
  '.sql',
  '.txt',
  '.md',
  '.svg',
  '.map',
  '.webmanifest',
  '.ts',
]);

/** Every file under `dir`, recursively. */
const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)],
  );

/**
 * The shipped text files that contain the repo's path in any spelling (`E:\MyStudio`,
 * `E:/MyStudio`, doubled backslashes, `/mnt/e/MyStudio`; case ignored). `node/` is binary and
 * skipped. A hit would mean the bundle only runs on this machine.
 */
export const findRepoPaths = (outDir: string, repoDir: string): string[] => {
  const needles = repoPathNeedles(repoDir);
  return filesUnder(outDir)
    .filter((file) => TEXT_EXTENSIONS.has(extname(file).toLowerCase()))
    .filter((file) => {
      const text = readFileSync(file, 'utf8').toLowerCase();
      return needles.some((needle) => text.includes(needle));
    })
    .map((file) => relative(outDir, file));
};

/** Throws when a required file is missing (`web/dist` only `withWeb`) or the bundle names the repo's path. */
export const verifyOutput = (plan: BuildPlan, withWeb: boolean): void => {
  const missing = requiredFiles(withWeb).filter((file) => !existsSync(join(plan.outDir, file)));
  if (missing.length > 0) throw new Error(`the bundle lacks: ${missing.join(', ')}`);
  const leaks = findRepoPaths(plan.outDir, plan.repoDir);
  if (leaks.length > 0) throw new Error(`the repo path is inside: ${leaks.join(', ')}`);
};
