import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { DEV_BUILD_ID, detectRuntimeLayout } from '../../apps/server/src/runtime-layout.ts';
import { DEV_BUILD, DEV_LAYOUT_FILE, bundleResources } from '../../apps/shell/src/resources.ts';
import {
  BUNDLE_OPTIONS,
  NODE_EXE_SHA256,
  OUT_FOLDERS,
  SHARP_PACKAGES,
  SHELL_DEFINES,
  buildId,
  buildPlan,
  isShipped,
  markerContent,
  outDirProblem,
  pinnedNodeVersion,
  repoPathNeedles,
  requiredFiles,
  storeNodeExe,
} from './plan.ts';

const REPO = 'E:\\MyStudio';
const OUT = 'E:\\MyStudio\\.cache\\app';
const spec = (name: string) => {
  const found = SHARP_PACKAGES.find((entry) => entry.name === name);
  if (found === undefined) throw new Error(`no spec ${name}`);
  return found;
};

const scratch = mkdtempSync(join(tmpdir(), 'build-plan-'));
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe('the file plan', () => {
  const plan = buildPlan(REPO, OUT, '1.2.3', '1.2.3+20261017T120000Z');

  it('keeps shared chunks beside the entries, so import.meta.dirname is the marker folder', () => {
    expect(BUNDLE_OPTIONS.output.chunkFileNames).not.toMatch(/[\\/]/);
    expect(BUNDLE_OPTIONS.platform).toBe('node');
    expect(BUNDLE_OPTIONS.external).toEqual(['sharp']);
  });

  it('puts every path where the packaged layout looks for it', () => {
    const bundle = join(scratch, 'server');
    mkdirSync(bundle, { recursive: true });
    writeFileSync(join(bundle, 'runtime-layout.json'), plan.marker.content);
    const layout = detectRuntimeLayout(bundle);
    expect(layout.mode).toBe('packaged');
    expect(layout.version).toBe('1.2.3');
    expect(layout.build).toBe('1.2.3+20261017T120000Z');
    expect(layout.root).toBe(scratch);
    // The same folders relative to the output as the plan's absolute ones.
    expect(layout.migrationsDir).toBe(join(scratch, 'migrations'));
    expect(plan.migrations.to).toBe(join(OUT, 'migrations'));
    expect(layout.webDist).toBe(join(scratch, 'web', 'dist'));
    expect(plan.webDist).toBe(join(OUT, 'web', 'dist'));
    expect(layout.nodeExe).toBe(join(scratch, 'node', 'node.exe'));
    expect(plan.nodeExe).toBe(join(OUT, 'node', 'node.exe'));
    expect(layout.serverMain).toBe(join(bundle, 'main.mjs'));
    expect(layout.launcherMain).toBe(join(bundle, 'launcher.mjs'));
    expect(plan.marker.path).toBe(join(OUT, 'server', 'runtime-layout.json'));
  });

  it('puts node, the launcher and the marker where the shell looks for them (apps/shell resources.ts)', () => {
    const bundle = join(scratch, 'server');
    mkdirSync(bundle, { recursive: true });
    writeFileSync(join(bundle, 'runtime-layout.json'), plan.marker.content);
    const layout = detectRuntimeLayout(bundle);
    const found = bundleResources(join(scratch, 'shell'));
    expect(found.nodeExe).toBe(layout.nodeExe);
    expect(found.launcherMain).toBe(layout.launcherMain);
    expect(found.markerFile).toBe(join(bundle, 'runtime-layout.json'));
    expect(plan.shell.dir).toBe(join(OUT, 'shell'));
    // The icons are the shell's own files from the master: the app icon and a tray pair per theme.
    const icons = bundleResources(plan.shell.dir);
    expect(icons.appIcon).toBe(join(plan.webDist, 'icons', 'app.ico'));
    expect(icons.trayIcons.dark).toBe(join(plan.webDist, 'icons', 'tray-dark.png'));
    expect(icons.trayIcons.light).toBe(join(plan.webDist, 'icons', 'tray-light.png'));
    // The OS drag's icon is the drag badge the same web build copies.
    expect(bundleResources(plan.shell.dir).dragIcon).toBe(
      join(plan.webDist, 'icons', 'drag-badge@2x.png'),
    );
  });

  it('writes the migrations from infra and the sharp packages under node_modules', () => {
    expect(plan.migrations.from).toBe(
      join(REPO, 'packages', 'infra', 'src', 'sqlite', 'migrations'),
    );
    expect(plan.nodeModules).toBe(join(OUT, 'node_modules'));
  });
});

describe('the marker', () => {
  it('is exactly { layout: "packaged", version, build } and ends with a newline', () => {
    const text = markerContent('0.4.0', '0.4.0+20261017T120000Z');
    expect(JSON.parse(text)).toEqual({
      layout: 'packaged',
      version: '0.4.0',
      build: '0.4.0+20261017T120000Z',
    });
    expect(text.endsWith('\n')).toBe(true);
  });

  it('stamps the build id as <version>+<UTC time> and changes it with every run', () => {
    const at = new Date('2026-10-17T09:05:07.123Z');
    expect(buildId('0.4.0', at)).toBe('0.4.0+20261017T090507Z');
    expect(buildId('0.4.0', new Date(at.getTime() + 1000))).not.toBe(buildId('0.4.0', at));
  });
});

describe('the sharp file list', () => {
  it('ships sharp’s package.json and dist/, not its sources or installer', () => {
    const sharp = spec('sharp');
    for (const rel of [
      '',
      'package.json',
      'dist',
      'dist\\sharp.mjs',
      'dist/index.cjs',
      'LICENSE',
    ]) {
      expect(isShipped(sharp, rel), rel).toBe(true);
    }
    for (const rel of ['src', 'src/sharp.cc', 'install', 'lib', 'README.md', 'node_modules/.bin']) {
      expect(isShipped(sharp, rel), rel).toBe(false);
    }
  });

  it('ships the binding’s index, versions and lib/, nothing else', () => {
    const binding = spec('@img/sharp-win32-x64');
    for (const rel of ['package.json', 'index.cjs', 'versions.json', 'lib', 'lib/libvips-42.dll']) {
      expect(isShipped(binding, rel), rel).toBe(true);
    }
    expect(isShipped(binding, 'README.md')).toBe(false);
    expect(isShipped(binding, 'libx/other')).toBe(false);
  });

  it('ships a pure-JS dependency whole, except its own node_modules', () => {
    const semver = spec('semver');
    expect(isShipped(semver, 'classes/range.js')).toBe(true);
    expect(isShipped(semver, 'README.md')).toBe(true);
    expect(isShipped(semver, 'node_modules')).toBe(false);
    expect(isShipped(semver, 'node_modules/.bin')).toBe(false);
  });

  it('requires the three library files of the binding and, only with the SPA, index.html', () => {
    const all = requiredFiles();
    for (const lib of ['sharp-win32-x64-0.35.5.node', 'libvips-42.dll', 'libvips-cpp-8.18.7.dll']) {
      expect(all).toContain(join('node_modules', '@img', 'sharp-win32-x64', 'lib', lib));
    }
    expect(all).toContain(join('web', 'dist', 'index.html'));
    expect(all).toContain(join('engine', 'requirements.lock'));
    expect(all).toContain(join('engine', 'launch.py'));
    expect(all).toContain(join('shell', 'main.mjs'));
    expect(all).toContain(join('shell', 'preload.cjs'));
    expect(requiredFiles(false)).not.toContain(join('web', 'dist', 'index.html'));
  });
});

describe('the output folder guard', () => {
  const state = (exists: boolean, empty: boolean, ours: boolean) => ({ exists, empty, ours });

  it('accepts a missing folder, an empty one and an earlier bundle', () => {
    expect(outDirProblem(OUT, REPO, state(false, true, false))).toBeUndefined();
    expect(outDirProblem(OUT, REPO, state(true, true, false))).toBeUndefined();
    expect(outDirProblem(OUT, REPO, state(true, false, true))).toBeUndefined();
  });

  it('refuses a non-empty folder this script did not write', () => {
    expect(outDirProblem(OUT, REPO, state(true, false, false))).toMatch(/not empty/);
  });

  it('refuses C:, the repo, a parent of it and the repo’s sources', () => {
    expect(outDirProblem('C:\\bundle', REPO, state(false, true, false))).toMatch(/C:/);
    expect(outDirProblem(REPO, REPO, state(true, false, true))).toMatch(/holds the repo/);
    expect(outDirProblem('E:\\', REPO, state(true, false, true))).toMatch(/holds the repo/);
    expect(outDirProblem(join(REPO, 'apps', 'server'), REPO, state(false, true, false))).toMatch(
      /source/,
    );
  });

  it('refuses the user’s data folder and the engines folder', () => {
    expect(outDirProblem(join(REPO, 'data', 'x'), REPO, state(false, true, false))).toMatch(/data/);
    expect(outDirProblem(join(REPO, 'engines', 'comfy'), REPO, state(false, true, false))).toMatch(
      /engines/,
    );
  });
});

describe('the pinned node.exe', () => {
  const lock = '\nsnapshots:\n\n  node@runtime:26.12.0:\n    resolution:\n';
  const pin = (version: string) => ({ devEngines: { runtime: { name: 'node', version } } });

  it('accepts a version that the lockfile resolves and the table knows', () => {
    expect(pinnedNodeVersion(pin('26.12.0'), lock)).toEqual({ version: '26.12.0' });
  });

  it('stops on a version missing from the lockfile or from the sha table', () => {
    expect(pinnedNodeVersion(pin('26.13.0'), lock)).toHaveProperty(
      'error',
      expect.stringMatching(/lock/),
    );
    const bumped = lock.replace('26.12.0', '99.0.0');
    expect(pinnedNodeVersion(pin('99.0.0'), bumped)).toHaveProperty(
      'error',
      expect.stringMatching(/NODE_EXE_SHA256/),
    );
    expect(pinnedNodeVersion({}, lock)).toHaveProperty('error');
  });

  it('agrees with this repo’s package.json and pnpm-lock.yaml', () => {
    const root = join(import.meta.dirname, '..', '..');
    const result = pinnedNodeVersion(
      JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')),
      readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8'),
    );
    expect(result).toEqual({ version: '26.12.0' });
    expect(NODE_EXE_SHA256['26.12.0']).toMatch(/^[0-9a-f]{64}$/);
  });

  it('finds the store copy under pnpm’s virtual folder', () => {
    expect(storeNodeExe(REPO, '26.12.0')).toBe(
      join(
        REPO,
        'node_modules',
        '.pnpm',
        'node@runtime+26.12.0',
        'node_modules',
        'node',
        'node.exe',
      ),
    );
  });
});

describe('the repo-path needles', () => {
  it('cover the Windows, escaped, forward-slash and WSL spellings, lower-cased', () => {
    expect(repoPathNeedles(REPO)).toEqual([
      'e:\\mystudio',
      'e:\\\\mystudio',
      'e:/mystudio',
      '/mnt/e/mystudio',
    ]);
  });
});

describe('the dev layout stays out of the release', () => {
  const plan = buildPlan(REPO, OUT, '1.2.3', '1.2.3+20261017T120000Z');

  it('builds the release shell with ONART_AGENT false and only the dev bundle with true', () => {
    expect(SHELL_DEFINES.release).toEqual({ ONART_AGENT: 'false' });
    expect(SHELL_DEFINES.dev).toEqual({ ONART_AGENT: 'true' });
  });

  it('puts no dev marker, no dev bundle folder and no agent entry into the release', () => {
    expect(OUT_FOLDERS.join()).not.toMatch(/dev|agent/);
    expect(requiredFiles().join()).not.toMatch(/dev-layout|shell-dev|agent/);
    expect(plan.entries.map((entry) => entry.name)).toEqual(['main', 'launcher', 'cli']);
    expect([plan.shell.main.input, plan.shell.preload.input].join()).not.toMatch(/agent/);
    // the only marker the release writes is the server's
    expect(plan.marker.path).toBe(join(OUT, 'server', 'runtime-layout.json'));
    expect(plan.marker.path).not.toContain(DEV_LAYOUT_FILE);
  });

  it('names the dev studio build as the server does', () => {
    expect(DEV_BUILD).toBe(DEV_BUILD_ID);
  });
});
