import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { bundleResources } from '../../apps/shell/src/resources.ts';
import { PRODUCT_APP_ID } from '../../packages/contracts/src/product.ts';
import { OUT_FOLDERS } from '../build-app/plan.ts';

import { en } from '../../packages/i18n/src/en/index.ts';
import { uk } from '../../packages/i18n/src/uk/index.ts';

import { NSIS_INCLUDE } from './guards.ts';
import {
  FOLDERS_PAGE,
  REQUIREMENTS_PAGE,
  UNINSTALL_SCRIPTS,
  UTF8_BOM,
  includeContent,
  nsisString,
  CONFIG_FILE,
  NSIS_GUID,
  isEarlierConfig,
  ELECTRON_BUILDER_VERSION,
  builderArgs,
  builderConfig,
  builderEnv,
  changedOnCMessage,
  catalogVersion,
  configContent,
  diffListings,
  envProblem,
  installerOutProblem,
  installerPlan,
  isUnchanged,
  pnpmExe,
  pnpmVersion,
  watchedDirs,
} from './plan.ts';
import { longestOnartFolder, WINDOWS_FOLDER_LIMIT } from './packed-paths.ts';
import { WINDOWS_PATH_LIMIT } from '../../packages/infra/src/engine/install/deepest-path.ts';

const REPO = 'E:\\MyStudio';
const plan = installerPlan(REPO, {
  outDir: 'E:\\MyStudio\\.cache\\installer',
  bundleDir: 'E:\\MyStudio\\.cache\\app',
  version: '1.2.3',
  electronVersion: '44.8.0',
});
const asRecord = (value: unknown): Record<string, unknown> => value as Record<string, unknown>;

describe('installerPlan', () => {
  it('keeps everything under the output folder and the caches under .cache', () => {
    expect(plan.stageDir).toBe(join(plan.outDir, 'stage'));
    expect(plan.configFile).toBe(join(plan.outDir, CONFIG_FILE));
    expect(plan.distDir).toBe(join(plan.outDir, 'dist'));
    expect(plan.unpackedResources).toBe(join(plan.distDir, 'win-unpacked', 'resources'));
    expect(plan.builderCache).toBe(join(REPO, '.cache', 'electron-builder'));
    expect(plan.electronCache).toBe(join(REPO, '.cache', 'electron'));
    for (const path of [plan.outDir, plan.builderCache, plan.electronCache]) {
      expect(path.toLowerCase().startsWith('e:')).toBe(true);
    }
  });

  it('reuses the downloads of the cache folder it is given, the main tree’s in a worktree', () => {
    const shared = installerPlan('E:\\MyStudio\\.cache\\wt\\tree', {
      outDir: 'E:\\MyStudio\\.cache\\wt\\tree\\.cache\\installer',
      bundleDir: 'E:\\MyStudio\\.cache\\wt\\tree\\.cache\\app',
      version: '1.2.3',
      electronVersion: '44.8.0',
      cacheDir: 'E:\\MyStudio\\.cache',
    });
    expect(shared.builderCache).toBe(join('E:\\MyStudio\\.cache', 'electron-builder'));
    expect(shared.electronCache).toBe(join('E:\\MyStudio\\.cache', 'electron'));
  });
});

describe('catalogVersion', () => {
  const yaml = [
    'packages:',
    '  - apps/*',
    'catalog:',
    "  '@orpc/client': 1.15.7",
    '  # a comment',
    '  electron: 44.8.0',
    '  vitest: 4.1.0 # note',
    'overrides:',
    '  other: 9.9.9',
    '',
  ].join('\r\n');

  it('reads a flat catalog entry, quoted or not', () => {
    expect(catalogVersion(yaml, 'electron')).toBe('44.8.0');
    expect(catalogVersion(yaml, '@orpc/client')).toBe('1.15.7');
    expect(catalogVersion(yaml, 'vitest')).toBe('4.1.0');
  });

  it('does not read past the catalog or find a missing name', () => {
    expect(catalogVersion(yaml, 'other')).toBeUndefined();
    expect(catalogVersion(yaml, 'missing')).toBeUndefined();
    expect(catalogVersion('packages:\n  - a\n', 'electron')).toBeUndefined();
  });

  it('finds electron in the real workspace file', () => {
    const real = readFileSync(join(import.meta.dirname, '..', '..', 'pnpm-workspace.yaml'), 'utf8');
    expect(catalogVersion(real, 'electron')).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

describe('pnpm', () => {
  it('reads the pinned version and builds the path of the pinned pnpm exe', () => {
    expect(pnpmVersion('pnpm@12.11.2+sha512.abc')).toBe('12.11.2');
    expect(pnpmVersion('npm@10.0.0')).toBeUndefined();
    expect(pnpmVersion(undefined)).toBeUndefined();
    const corepack = join(REPO, '.cache', 'corepack');
    expect(pnpmExe(corepack, '12.11.2')).toBe(
      join(corepack, 'v1', 'pnpm', '12.11.2', 'pnpm-native.exe'),
    );
  });

  it('runs the pinned electron-builder through dlx, unsigned-friendly and never publishing', () => {
    const args = builderArgs(plan);
    expect(args.slice(0, 2)).toEqual(['dlx', `electron-builder@${ELECTRON_BUILDER_VERSION}`]);
    expect(args).toContain(plan.configFile);
    expect(args).toContain(plan.stageDir);
    expect(args.join(' ')).toContain('--publish never');
    expect(args.join(' ')).toContain('--win nsis');
  });
});

describe('builderConfig', () => {
  const config = builderConfig(plan);

  it('edits the exe’s resources (the icon, the version info): signAndEditExecutable would skip all of it', () => {
    const win = asRecord(config.win);
    expect(win).not.toHaveProperty('signAndEditExecutable');
    const icon = join(import.meta.dirname, '..', '..', 'apps', 'web', 'public', 'icons', 'app.ico');
    expect(win.icon).toBe(plan.iconFile);
    expect(plan.iconFile.endsWith(join('icons', 'app.ico'))).toBe(true);
    expect(existsSync(icon)).toBe(true);
    const nsis = asRecord(config.nsis);
    expect([nsis.installerIcon, nsis.uninstallerIcon]).toEqual([plan.iconFile, plan.iconFile]);
  });

  it('gives the installer and the uninstaller the one band the build draws into its output folder', () => {
    const nsis = asRecord(config.nsis);
    expect([nsis.installerSidebar, nsis.uninstallerSidebar]).toEqual([
      plan.sidebarFile,
      plan.sidebarFile,
    ]);
    expect(plan.sidebarFile).toBe(join(plan.outDir, 'installer-sidebar.bmp'));
  });

  it('copies the bundle folders into resources as they are, and only the stub into the archive', () => {
    expect(config.extraResources).toEqual([
      ...OUT_FOLDERS.map((folder) => ({ from: join(plan.bundleDir, folder), to: folder })),
      { from: UNINSTALL_SCRIPTS, to: 'uninstall' },
      { from: plan.pinnedFile, to: 'uninstall/pinned-sha256.json' },
    ]);
    expect(config.files).toEqual(['package.json', 'main.mjs']);
    expect(config.asar).toBe(true);
  });

  it('puts the Electron download and the output on E:, and turns runAsNode off', () => {
    expect(asRecord(config.electronDownload).cache).toBe(plan.electronCache);
    expect(asRecord(config.directories).output).toBe(plan.distDir);
    expect(asRecord(config.electronFuses).runAsNode).toBe(false);
  });

  it('carries the product’s app id and an uninstall key that does not follow it', () => {
    expect(config.appId).toBe(PRODUCT_APP_ID);
    // Frozen once an install exists: a changed id or key installs beside the earlier app instead of over it.
    expect(PRODUCT_APP_ID).toBe('app.onart.studio');
    expect(NSIS_GUID).toBe('68f6a70a-b6a1-4242-bf0b-5aa9f6cc839a');
    expect(NSIS_GUID).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(asRecord(config.nsis).guid).toBe(NSIS_GUID);
  });

  it('knows the folder of an earlier run by this app id, and no other', () => {
    expect(isEarlierConfig({ appId: PRODUCT_APP_ID })).toBe(true);
    expect(isEarlierConfig({ appId: 'com.example.other' })).toBe(false);
    expect(isEarlierConfig(null)).toBe(false);
  });

  it('targets a per-user NSIS installer that never deletes app data and leaves no extra shortcut', () => {
    expect(asRecord(config.win).target).toEqual([{ target: 'nsis', arch: ['x64'] }]);
    const nsis = asRecord(config.nsis);
    expect(nsis.perMachine).toBe(false);
    expect(nsis.oneClick).toBe(false);
    // no stock directory page: the folder page asks the Onart folder and the folder for engines and models
    expect(nsis.allowToChangeInstallationDirectory).toBe(false);
    expect(nsis.deleteAppDataOnUninstall).toBe(false);
    expect(nsis.include).toBe(plan.includeFile);
    expect(nsis.createDesktopShortcut).toBe(false);
    expect(nsis.runAfterFinish).toBe(true);
    expect(nsis.artifactName).toBe('Onart-Setup-${version}.${ext}');
  });

  it('serializes to JSON the builder can load', () => {
    expect(JSON.parse(configContent(plan))).toEqual(config);
  });

  it('places the shell where bundleResources expects the rest to sit beside it', () => {
    const resources = 'C:\\Fake\\resources';
    const inResources = bundleResources(join(resources, 'shell'));
    const shipped = new Set(OUT_FOLDERS.map((folder) => join(resources, folder)));
    for (const path of [inResources.nodeExe, inResources.launcherMain, inResources.markerFile]) {
      const folder = path.slice(resources.length + 1).split('\\')[0] ?? '';
      expect(shipped.has(join(resources, folder))).toBe(true);
    }
  });
});

describe('builderEnv', () => {
  it('points both caches into .cache, replacing any spelling of them, and keeps the rest', () => {
    const env = builderEnv(plan, {
      PATH: 'x',
      Electron_Builder_Cache: 'C:\\old',
      ELECTRON_CONFIG_CACHE: 'C:\\old2',
      CSC_IDENTITY_AUTO_DISCOVERY: 'true',
      GONE: undefined,
    });
    expect(env).toEqual({
      PATH: 'x',
      ELECTRON_BUILDER_CACHE: plan.builderCache,
      electron_config_cache: plan.electronCache,
      CSC_IDENTITY_AUTO_DISCOVERY: 'false',
    });
  });
});

describe('envProblem', () => {
  it('wants TEMP and TMP set and off C:', () => {
    expect(envProblem({ TEMP: 'E:\\t', TMP: 'E:\\t' })).toBeUndefined();
    expect(envProblem({ TEMP: 'E:\\t' })).toMatch(/TMP is not set/);
    expect(envProblem({ TEMP: 'c:\\Users\\x\\Temp', TMP: 'E:\\t' })).toMatch(/TEMP is .*on C:/);
  });
});

describe('installerOutProblem', () => {
  const state = { exists: true, empty: false, ours: true };
  it('refuses C:, the repo and its sources', () => {
    expect(installerOutProblem('C:\\out', REPO, state)).toMatch(/C:/);
    expect(installerOutProblem(REPO, REPO, state)).toMatch(/holds the repo/);
    expect(installerOutProblem('E:\\MyStudio\\apps\\x', REPO, state)).toMatch(/source/);
  });

  it('accepts a missing, empty or earlier installer folder and refuses a foreign one', () => {
    const out = 'E:\\MyStudio\\.cache\\installer';
    expect(
      installerOutProblem(out, REPO, { exists: false, empty: true, ours: false }),
    ).toBeUndefined();
    expect(
      installerOutProblem(out, REPO, { exists: true, empty: true, ours: false }),
    ).toBeUndefined();
    expect(installerOutProblem(out, REPO, state)).toBeUndefined();
    expect(installerOutProblem(out, REPO, { exists: true, empty: false, ours: false })).toMatch(
      /not an installer folder/,
    );
  });
});

describe('watchedDirs', () => {
  it('needs LOCALAPPDATA', () => {
    expect(() => watchedDirs({})).toThrow(/LOCALAPPDATA/);
  });
});

describe('diffListings', () => {
  const before = new Map([
    ['a', 1],
    ['b', 2],
    ['c', 3],
  ]);

  it('is empty for equal listings', () => {
    expect(isUnchanged(diffListings(before, new Map(before)))).toBe(true);
  });

  it('reports added, removed and resized entries, sorted', () => {
    const after = new Map([
      ['a', 1],
      ['c', 4],
      ['z', 1],
      ['d', 1],
    ]);
    const diff = diffListings(before, after);
    expect(diff).toEqual({ added: ['d', 'z'], removed: ['b'], changed: ['c'] });
    expect(isUnchanged(diff)).toBe(false);
  });
});

describe('changedOnCMessage', () => {
  it('lists each difference with its sign and caps the list', () => {
    const text = changedOnCMessage({ added: ['n'], removed: ['r'], changed: ['c'] });
    expect(text).toContain('  + n\n  - r\n  ~ c');
    expect(text).toMatch(/another process/);
    const many = changedOnCMessage({
      added: Array.from({ length: 45 }, (_, index) => `f${String(index)}`),
      removed: [],
      changed: [],
    });
    expect(many).toContain('... and 5 more');
    expect(many).not.toContain('f44');
  });
});

describe('the release version', () => {
  it('is one version in the root, every app, package and adapter, which the installer and Electron both read', () => {
    const repo = join(import.meta.dirname, '..', '..');
    const manifests = [
      join(repo, 'package.json'),
      ...['apps', 'packages', 'adapters'].flatMap((folder) =>
        readdirSync(join(repo, folder), { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => join(repo, folder, entry.name, 'package.json'))
          .filter((file) => existsSync(file)),
      ),
    ];
    const versions = new Map(
      manifests.map((file) => [
        file.slice(repo.length + 1),
        (JSON.parse(readFileSync(file, 'utf8')) as { version: string }).version,
      ]),
    );
    expect(versions.size).toBeGreaterThan(8);
    expect(new Set(versions.values()), JSON.stringify([...versions])).toHaveProperty('size', 1);
  });
});

describe('the longest Onart folder', () => {
  it('leaves room under <Onart folder>\\app\\ for the deepest file and the deepest folder within the Windows limits', () => {
    const below = '\\app\\'.length;
    const file = `resources\\server\\${'a'.repeat(100)}.js`;
    expect(longestOnartFolder({ files: [file, 'Onart.exe'], folders: ['resources'] })).toBe(
      WINDOWS_PATH_LIMIT - below - file.length,
    );
    // a folder deep enough leaves less room than any file: Windows makes a folder only up to a shorter limit
    const folder = `resources\\${'b'.repeat(120)}`;
    expect(longestOnartFolder({ files: [file], folders: [folder] })).toBe(
      WINDOWS_FOLDER_LIMIT - below - folder.length,
    );
  });
});

describe('the requirements page', () => {
  const include = includeContent(150, 70);
  const config = builderConfig(plan);
  const pages = { uk: uk.installer.requirements, en: en.installer.requirements };

  it('holds the uk and en text of the trees, first in English, beside the two static scripts', () => {
    expect(include.startsWith(UTF8_BOM)).toBe(true);
    for (const [id, lcid, words] of [
      ['en_US', 1033, pages.en],
      ['uk_UA', 1058, pages.uk],
    ] as const) {
      expect(include).toContain(
        `LangString onartRequirementsTitle ${String(lcid)} "${words.title}"`,
      );
      expect(include).toContain(`LangString onartRequirementsText ${String(lcid)} "${words.text}"`);
      expect(asRecord(config.nsis).installerLanguages).toContain(id);
    }
    for (const [lcid, words] of [
      [1033, en.installer.folders],
      [1058, uk.installer.folders],
    ] as const) {
      expect(include).toContain(`LangString onartFoldersTitle ${String(lcid)} "${words.title}"`);
      expect(include).toContain(
        `LangString onartFoldersFull ${String(lcid)} "${words.refusals.full}"`,
      );
    }
    expect(asRecord(config.nsis).installerLanguages).toEqual(['en_US', 'uk_UA']);
    expect(asRecord(config.nsis).unicode).toBe(true);
    expect(include).toContain(`!include "${NSIS_INCLUDE}"`);
    expect(include).toContain(`!include "${REQUIREMENTS_PAGE}"`);
    expect(include).toContain(`!include "${FOLDERS_PAGE}"`);
    // the names the static scripts take from the code are defined before they are included
    expect(include.indexOf('!define ONART_PROGRAM_FOLDER "app"')).toBeLessThan(
      include.indexOf(`!include "${NSIS_INCLUDE}"`),
    );
    expect(nsisString('a "b" $c\nd')).toBe('a $\\"b$\\" $$c$\\r$\\nd');
  });

  it("says what the hardware banner says: the driver's version, Windows 11 and the engine's size, in both languages", () => {
    for (const [words, banner] of [
      [pages.uk, uk.web.entities.environment.hardware],
      [pages.en, en.web.entities.environment.hardware],
    ] as const) {
      const driver = /\d+/.exec(banner.oldDriver)?.[0] ?? '';
      const windows = /Windows \d+/.exec(banner.needsWindows11)?.[0] ?? '';
      const size = /≈ ?[\d.,]+GB/.exec(banner.engineCost)?.[0] ?? '';
      expect(driver).not.toBe('');
      expect(windows).not.toBe('');
      expect(size).not.toBe('');
      for (const fact of [driver, windows, size]) expect(words.text).toContain(fact);
    }
  });
});
