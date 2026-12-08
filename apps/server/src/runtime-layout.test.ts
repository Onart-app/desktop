import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { devUvExe, STUDIO_MIGRATIONS_DIR } from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { parseServerArgs } from './args.ts';
import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { engineHomeOf } from './engine-home.ts';
import { parseLauncherArgs } from './launcher/args.ts';
import { mainTreeOf } from './main-tree.ts';
import { catalogRoots } from './model-roots.ts';
import { buildOutputRootPolicy } from './output-root.ts';
import {
  DEV_BUILD_ID,
  detectRuntimeLayout,
  LAYOUT_MARKER_FILE,
  PACKAGED_CLI_MAIN,
  PACKAGED_LAUNCHER_EXE,
  PACKAGED_LAUNCHER_MAIN,
  PACKAGED_SERVER_MAIN,
  PACKAGED_SKILL_FILE,
  PACKAGED_UV_EXE,
  PACKAGED_VC_DIR,
} from './runtime-layout.ts';
import { noGpu } from './testing/no-gpu.ts';

let sandbox: string;
beforeEach(() => {
  sandbox = mkdtempSync(join(tmpdir(), '6.2a-'));
});
afterEach(() => {
  rmSync(sandbox, { recursive: true, force: true, maxRetries: 5 });
});

/** The former repo-relative constant, computed the way the old code did, for byte-for-byte checks. */
const fromSrc = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

/** An installed app's resources folder as the build script lays it out, with a fake bundle. */
const fakeResources = (version = '9.8.7'): { resources: string; bundle: string } => {
  const resources = join(sandbox, 'resources');
  const bundle = join(resources, 'server');
  mkdirSync(bundle, { recursive: true });
  writeFileSync(
    join(bundle, LAYOUT_MARKER_FILE),
    JSON.stringify({ layout: 'packaged', version, build: `${version}+test` }),
  );
  cpSync(STUDIO_MIGRATIONS_DIR, join(resources, 'migrations'), { recursive: true });
  mkdirSync(join(resources, 'web', 'dist'), { recursive: true });
  writeFileSync(
    join(resources, 'web', 'dist', 'index.html'),
    '<!doctype html><title>Packed</title></html>',
  );
  writeFileSync(join(resources, 'web', 'dist', 'build.json'), JSON.stringify({ stamp: 'packed' }));
  return { resources, bundle };
};

describe('the dev layout (the repo, as before)', () => {
  const layout = detectRuntimeLayout();

  it('resolves every former constant to the same path', () => {
    expect(layout.mode).toBe('dev');
    expect(layout.vcDir).toBeUndefined(); // a dev run bundles no runtime
    expect(layout.build).toBe(DEV_BUILD_ID);
    expect(layout.root).toBe(fromSrc('../../../').replace(/[\\/]$/, ''));
    // data, the installed engine and the models are the main tree's: the same folders unless this run is a worktree
    const main = mainTreeOf(layout.root);
    expect(layout.resolveDataDir(undefined)).toBe(join(main, 'data'));
    expect(layout.engineHome(layout.resolveDataDir(undefined))).toBe(
      `${join(main, 'engines', 'comfy')}${sep}`,
    );
    expect(layout.enginesDir('ignored')).toBe(`${join(main, 'engines')}${sep}`);
    expect(layout.modelsHome('ignored')).toBe(join(main, 'models'));
    // a worktree's studio never puts that tree on the user's PATH
    expect(layout.commandDir).toBe(
      layout.root === main ? join(main, '.cache', 'onart-cmd') : undefined,
    );
    // the engine's tracked files are this tree's (the home itself outside a worktree, so an install copies nothing)
    expect(layout.engineResources).toBe(fromSrc('../../../engines/comfy/').replace(/[\\/]$/, ''));
    expect(layout.webDist).toBe(join(fromSrc('http/'), '..', '..', '..', 'web', 'dist'));
    expect(layout.migrationsDir).toBe(fromSrc('../../../packages/infra/src/sqlite/migrations/'));
    expect(layout.serverMain).toBe(fromSrc('main.ts'));
    expect(layout.launcherMain).toBe(fromSrc('launcher/main.ts'));
    expect(layout.nodeExe).toBe(process.execPath);
    expect(layout.serverCwd('ignored')).toBe(layout.root);
    const cache = join(layout.root, '.cache');
    expect(layout.scratch('ignored')).toEqual({
      tmp: join(cache, 'tmp'),
      compileCache: join(cache, 'node-compile'),
    });
  });

  it('keeps --data-dir when given, resolved to an absolute path', () => {
    expect(layout.resolveDataDir(sandbox)).toBe(sandbox);
  });
});

describe('the dev layout and the pinned uv', () => {
  /** A repo-shaped folder: the server's module folder with the package file the layout reads. */
  const fakeRepo = (): { root: string; moduleDir: string } => {
    const root = join(sandbox, 'repo');
    const moduleDir = join(root, 'apps', 'server', 'src');
    mkdirSync(moduleDir, { recursive: true });
    writeFileSync(
      join(root, 'apps', 'server', 'package.json'),
      JSON.stringify({ version: '1.0.0' }),
    );
    return { root, moduleDir };
  };

  it('runs the pinned uv the dev tool fetched, once it is there, and no uv of its own before', () => {
    const { root, moduleDir } = fakeRepo();
    const layout = detectRuntimeLayout(moduleDir);
    // none fetched: the uv on PATH stays the install's, with its own refusal
    expect(layout.uvExe).toBeUndefined();
    const pinned = devUvExe(root);
    mkdirSync(dirname(pinned), { recursive: true });
    writeFileSync(pinned, '');
    // the same layout, read again: a tool run while the studio is up takes effect at once
    expect(layout.uvExe).toBe(pinned);
  });
});

describe('the packaged layout (a fake resources folder)', () => {
  it('is chosen by the marker beside the bundle and resolves every path under resources', () => {
    const { resources, bundle } = fakeResources();
    const layout = detectRuntimeLayout(bundle);
    const data = join(sandbox, 'data');

    expect(layout.mode).toBe('packaged');
    expect(layout.version).toBe('9.8.7');
    expect(layout.build).toBe('9.8.7+test');
    expect(layout.root).toBe(resources);
    expect(layout.migrationsDir).toBe(join(resources, 'migrations'));
    expect(layout.webDist).toBe(join(resources, 'web', 'dist'));
    expect(layout.serverMain).toBe(join(bundle, PACKAGED_SERVER_MAIN));
    expect(layout.launcherMain).toBe(join(bundle, PACKAGED_LAUNCHER_MAIN));
    expect(layout.nodeExe).toBe(join(resources, 'node', 'node.exe'));
    expect(layout.resolveDataDir(data)).toBe(data);
    // the engine and the models are the app's own, beside the data folder: they follow it when the root moves
    expect(layout.engineHome(data)).toBe(join(sandbox, 'engine', '/'));
    expect(layout.enginesDir(data)).toBe(join(sandbox, 'engine', '/'));
    // a config naming the engine home moves the engines' root to that home's parent: llama.cpp and the guards follow it
    const shared = join(sandbox, 'shared', 'engines', 'comfy');
    expect(layout.enginesDir(data, shared)).toBe(join(sandbox, 'shared', 'engines', '/'));
    expect(layout.modelsHome(data)).toBe(join(sandbox, 'models'));
    const moved = join(sandbox, 'root', 'data');
    expect(layout.engineHome(moved)).toBe(join(sandbox, 'root', 'engine', '/'));
    expect(layout.modelsHome(moved)).toBe(join(sandbox, 'root', 'models'));
    // the agents' door and uv ship in the bundle: the CLI, its skill and the command's exe beside the server, uv under resources
    expect(layout.cliMain).toBe(join(bundle, PACKAGED_CLI_MAIN));
    expect(layout.skillFile).toBe(join(bundle, PACKAGED_SKILL_FILE));
    expect(layout.launcherExe).toBe(join(bundle, PACKAGED_LAUNCHER_EXE));
    expect(layout.uvExe).toBe(join(resources, PACKAGED_UV_EXE));
    expect(layout.vcDir).toBe(join(resources, PACKAGED_VC_DIR));
    expect(layout.engineResources).toBe(join(resources, 'engine'));
    expect(layout.serverCwd(data)).toBe(data);
    expect(layout.scratch(data)).toEqual({
      tmp: join(data, 'cache', 'tmp'),
      compileCache: join(data, 'cache', 'node-compile'),
    });
  });

  it('has no repo default: every path lies in the install folder (resources, engine, models) or the data dir', () => {
    const { resources, bundle } = fakeResources();
    const layout = detectRuntimeLayout(bundle);
    const data = join(sandbox, 'data');
    const dev = detectRuntimeLayout();
    const answers = [
      layout.root,
      layout.migrationsDir,
      layout.webDist,
      layout.serverMain,
      layout.launcherMain,
      layout.nodeExe,
      layout.engineHome(data),
      layout.enginesDir(data),
      layout.modelsHome(data),
      layout.serverCwd(data),
      layout.scratch(data).tmp,
      layout.scratch(data).compileCache,
    ];
    for (const answer of answers) {
      expect(answer.startsWith(sandbox)).toBe(true);
    }
    expect(layout.engineHome(data)).not.toBe(dev.engineHome(data));
    expect(layout.modelsHome(data)).not.toBe(dev.modelsHome(data));
    // the folders an upgrade must keep lie beside the resources it replaces, not in them or in the data dir
    for (const kept of [layout.engineHome(data), layout.modelsHome(data)]) {
      expect(kept.startsWith(resources)).toBe(false);
      expect(kept.startsWith(data)).toBe(false);
    }
    expect(layout.version).not.toBe(dev.version);
  });

  it('refuses a data dir that was not named, in plain words', () => {
    const layout = detectRuntimeLayout(fakeResources().bundle);

    expect(() => layout.resolveDataDir(undefined)).toThrow(/--data-dir <folder>/);
    expect(() => layout.resolveDataDir(undefined)).toThrow(/no default data folder/);
  });

  it('refuses to start without --data-dir: the server and the launcher both fail in loadConfig', async () => {
    const layout = detectRuntimeLayout(fakeResources().bundle);

    await expect(loadConfig(parseServerArgs([]), layout)).rejects.toThrow(/--data-dir <folder>/);
    await expect(loadConfig(parseServerArgs([]), layout)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(loadConfig({ port: 1 }, layout)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    const { command, open, ...overrides } = parseLauncherArgs(['status']);
    expect([command, open]).toEqual(['status', false]);
    await expect(loadConfig(overrides, layout)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect((await loadConfig({ dataDir: sandbox }, layout)).dataDir).toBe(sandbox);
  });

  it('keeps the engine and the models folders of the install out of the output roots', async () => {
    const layout = detectRuntimeLayout(fakeResources().bundle);
    const data = join(sandbox, 'data');
    const policy = buildOutputRootPolicy(
      await loadConfig({ dataDir: data, modelsHome: layout.modelsHome(data) }, layout),
      layout,
    );

    expect(policy(join(sandbox, 'engine', 'out'))).toMatch(/engine's folder/);
    expect(policy(join(sandbox, 'models', 'out'))).toMatch(/a model folder/);
    expect(policy(join(data, 'cache', 'x'))).toMatch(/service folder/);
  });

  it("hands the config the install folder's models folder, and lets paths.engine and paths.models win", async () => {
    const layout = detectRuntimeLayout(fakeResources().bundle);
    const data = join(sandbox, 'data');
    mkdirSync(data);

    const plain = await loadConfig({ dataDir: data, modelsHome: layout.modelsHome(data) }, layout);
    expect(plain.modelsHome).toBe(join(sandbox, 'models'));
    expect(engineHomeOf(plain, layout)).toBe(join(sandbox, 'engine', '/'));
    expect(catalogRoots(plain).filter((root) => !root.readOnly)).toEqual([
      { path: join(sandbox, 'models'), readOnly: false },
    ]);

    writeFileSync(
      join(data, 'config.json'),
      JSON.stringify({ paths: { engine: 'D:\\comfy', models: 'D:\\weights' } }),
    );
    const chosen = await loadConfig({ dataDir: data, modelsHome: layout.modelsHome(data) }, layout);
    expect(engineHomeOf(chosen, layout)).toBe('D:\\comfy');
    expect(catalogRoots(chosen).filter((root) => !root.readOnly)).toEqual([
      { path: 'D:\\weights', readOnly: false },
    ]);
  });

  it('serves a studio from the fake resources: migrations, SPA and version', async () => {
    const { resources } = fakeResources();
    const layout = detectRuntimeLayout(join(resources, 'server'));
    const data = join(sandbox, 'data');
    const app = createApp(await loadConfig({ dataDir: data, port: 0 }, layout), {
      gpu: noGpu,
      layout,
    });
    try {
      const running = await app.start();
      const applied = readdirSync(join(resources, 'migrations')).length;
      expect(running.migrationsApplied).toHaveLength(applied);

      const health = await fetch(`${running.url}/health`);
      expect(await health.json()).toMatchObject({
        ok: true,
        version: '9.8.7',
        build: '9.8.7+test',
      });
      const spa = await fetch(`${running.url}/app/`);
      expect(await spa.text()).toContain('<title>Packed</title>');
    } finally {
      await app.stop();
    }
  });
});

describe('the marker', () => {
  it('is an INTERNAL error when it is not valid, never a silent fall back to the repo', () => {
    const { bundle } = fakeResources();
    const marker = join(bundle, LAYOUT_MARKER_FILE);

    writeFileSync(marker, '{ not json');
    expect(() => detectRuntimeLayout(bundle)).toThrow(/not a valid layout marker/);
    writeFileSync(marker, JSON.stringify({ layout: 'dev', version: '1.0.0', build: 'x' }));
    expect(() => detectRuntimeLayout(bundle)).toThrow(/not a valid layout marker/);
    writeFileSync(marker, JSON.stringify({ layout: 'packaged', version: '1.0.0' }));
    expect(() => detectRuntimeLayout(bundle)).toThrow(/not a valid layout marker/);
    writeFileSync(marker, JSON.stringify({ layout: 'packaged' }));
    expect(() => detectRuntimeLayout(bundle)).toThrow(/not a valid layout marker/);
  });
});

describe('who owns the engine home', () => {
  it("is the repo's main tree and an installed app, never a linked worktree", () => {
    const sourceDir = (tree: string): string => {
      const dir = join(tree, 'apps', 'server', 'src');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(tree, 'apps', 'server', 'package.json'), '{"version":"1.2.3"}');
      return dir;
    };
    const main = join(sandbox, 'main');
    mkdirSync(join(main, '.git', 'worktrees', 'task'), { recursive: true });
    const tree = join(main, '.cache', 'wt', 'task');
    mkdirSync(tree, { recursive: true });
    writeFileSync(join(tree, '.git'), 'gitdir: ../../../.git/worktrees/task\n');

    expect(detectRuntimeLayout(sourceDir(main)).ownsEngineHome).toBe(true);
    expect(detectRuntimeLayout(sourceDir(tree)).ownsEngineHome).toBe(false);
    expect(detectRuntimeLayout(fakeResources().bundle).ownsEngineHome).toBe(true);
  });
});

describe('mainTreeOf', () => {
  it('is the repo itself, or the main tree a linked worktree names in its .git file', () => {
    const main = mkdtempSync(join(tmpdir(), 'main-tree-'));
    try {
      mkdirSync(join(main, '.git', 'worktrees', 'task'), { recursive: true });
      const tree = join(main, '.cache', 'wt', 'task');
      mkdirSync(tree, { recursive: true });
      writeFileSync(join(tree, '.git'), 'gitdir: ../../../.git/worktrees/task\n');
      expect(mainTreeOf(main)).toBe(main);
      expect(mainTreeOf(tree)).toBe(main);
    } finally {
      rmSync(main, { recursive: true, force: true });
    }
  });
});
