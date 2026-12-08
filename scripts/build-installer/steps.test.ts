import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { OUT_FOLDERS } from '../build-app/plan.ts';

import {
  MIN_INSTALLER_BYTES,
  UNINSTALL_SCRIPTS,
  configContent,
  includeContent,
  installerPlan,
} from './plan.ts';
import { longestOnartFolder } from './packed-paths.ts';
import { WINDOWS_PATH_LIMIT } from '../../packages/infra/src/engine/install/deepest-path.ts';
import {
  listTree,
  loadSetup,
  packedPaths,
  prepareBundle,
  prepareOutDir,
  snapshotWatched,
  verifyInstaller,
  writeInstallerHash,
  writeStage,
} from './steps.ts';

const scratch = mkdtempSync(join(tmpdir(), 'build-installer-'));
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

let counter = 0;
/** A plan whose output and bundle are fresh folders in the scratch dir (the repo is a different folder). */
const freshPlan = () => {
  counter += 1;
  const root = join(scratch, `case-${String(counter)}`);
  return installerPlan(join(scratch, 'repo'), {
    outDir: join(root, 'out'),
    bundleDir: join(root, 'bundle'),
    version: '1.0.0',
    electronVersion: '44.8.0',
  });
};
const put = (file: string, text: string): void => {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, text);
};

describe('listTree', () => {
  it('lists files with sizes under a prefix, folders only on request, and a missing folder as empty', () => {
    const dir = join(scratch, 'tree');
    put(join(dir, 'a.txt'), 'abc');
    put(join(dir, 'sub', 'b.txt'), 'de');
    mkdirSync(join(dir, 'empty'));
    expect([...listTree(dir, 'p', false)].sort()).toEqual([
      ['p/a.txt', 3],
      ['p/sub/b.txt', 2],
    ]);
    expect(listTree(dir, 'p', true).get('p/empty')).toBe(-1);
    expect(listTree(join(scratch, 'nope'), 'p', true).size).toBe(0);
  });
});

describe('snapshotWatched', () => {
  it('marks an absent folder and lists the present ones, so a new folder shows in a diff', () => {
    const present = join(scratch, 'watch-present');
    put(join(present, 'x', 'y.bin'), '12345');
    const snapshot = snapshotWatched([
      { label: 'here', dir: present },
      { label: 'gone', dir: join(scratch, 'watch-absent') },
    ]);
    expect(Object.fromEntries(snapshot)).toEqual({
      here: -1,
      'here/x': -1,
      'here/x/y.bin': 5,
      gone: -2,
    });
  });

  it('leaves out a skipped subfolder, so a log another program rotates there never fails the build', () => {
    const cache = join(scratch, 'watch-skip');
    put(join(cache, '_cacache', 'index'), 'abc');
    put(join(cache, '_logs', '2026-12-08-debug-0.log'), 'log');
    const snapshot = snapshotWatched([{ label: 'npm', dir: cache, skip: ['_logs'] }]);
    expect(Object.fromEntries(snapshot)).toEqual({
      npm: -1,
      'npm/_cacache': -1,
      'npm/_cacache/index': 3,
    });
  });
});

describe('prepareOutDir', () => {
  it('creates the folder, refuses a foreign non-empty one and empties only stage and dist of ours', () => {
    const plan = freshPlan();
    prepareOutDir(plan);
    expect(existsSync(plan.outDir)).toBe(true);

    put(join(plan.outDir, 'stage', 'old.txt'), 'x');
    put(join(plan.outDir, 'dist', 'old.exe'), 'x');
    put(plan.configFile, configContent(plan));
    put(join(plan.outDir, 'keep.txt'), 'k');
    prepareOutDir(plan);
    expect(existsSync(join(plan.outDir, 'stage'))).toBe(false);
    expect(existsSync(join(plan.outDir, 'dist'))).toBe(false);
    expect(existsSync(join(plan.outDir, 'keep.txt'))).toBe(true);

    const foreign = freshPlan();
    put(join(foreign.outDir, 'something.txt'), 'x');
    expect(() => {
      prepareOutDir(foreign);
    }).toThrow(/not an installer folder/);
    expect(existsSync(join(foreign.outDir, 'something.txt'))).toBe(true);
  });

  it('refuses a foreign Electron project whose electron-builder.json is not ours', () => {
    const plan = freshPlan();
    put(plan.configFile, JSON.stringify({ appId: 'com.someone.app' }));
    put(join(plan.outDir, 'dist', 'user.txt'), 'u');
    expect(() => {
      prepareOutDir(plan);
    }).toThrow(/not an installer folder/);
    expect(existsSync(join(plan.outDir, 'dist', 'user.txt'))).toBe(true);
    put(plan.configFile, 'not json');
    expect(() => {
      prepareOutDir(plan);
    }).toThrow(/not an installer folder/);
  });
});

describe('writeStage', () => {
  it('writes the stub, the config and both cache folders', () => {
    const plan = freshPlan();
    const pinned = 'ab'.repeat(32);
    put(
      plan.catalogFile,
      `{"files":[{"sha256": "${pinned}"},{"sha256":"${pinned}"},{"sha256":"short"}]}`,
    );
    writeStage(plan, 77);
    expect(JSON.parse(readFileSync(plan.pinnedFile, 'utf8'))).toEqual([pinned]);
    expect(JSON.parse(readFileSync(join(plan.stageDir, 'package.json'), 'utf8'))).toMatchObject({
      main: 'main.mjs',
    });
    expect(readFileSync(join(plan.stageDir, 'main.mjs'), 'utf8')).toContain('resourcesPath');
    expect(JSON.parse(readFileSync(plan.configFile, 'utf8'))).toMatchObject({ npmRebuild: false });
    expect(readFileSync(plan.includeFile, 'utf8')).toBe(
      includeContent(longestOnartFolder(packedPaths(plan)), 77),
    );
    expect(existsSync(plan.builderCache)).toBe(true);
    expect(existsSync(plan.electronCache)).toBe(true);
  });

  it('lets the folder page take an Onart folder only as long as the deepest packed file of the bundle allows', () => {
    const plan = freshPlan();
    put(plan.catalogFile, '{}');
    // a file name past 12 characters: the file, not its folder, is what bounds the Onart folder
    const deep = ['node_modules', 'a'.repeat(60), 'b'.repeat(60), `${'c'.repeat(16)}.js`];
    put(join(plan.bundleDir, 'server', ...deep), 'x');
    writeStage(plan, 77);
    const longest = WINDOWS_PATH_LIMIT - `\\app\\resources\\server\\${deep.join('\\')}`.length;
    expect(readFileSync(plan.includeFile, 'utf8')).toContain(
      `!define ONART_FOLDER_MAX_LENGTH ${String(longest)}\r\n`,
    );
  });
});

describe('writeInstallerHash', () => {
  it('writes <installer>.sha256 beside the installer with the installer’s own hash and name', async () => {
    const plan = freshPlan();
    const installer = join(plan.distDir, plan.installerName);
    put(installer, 'the installer bytes');

    const written = await writeInstallerHash(plan);

    expect(written.file).toBe(`${installer}.sha256`);
    expect(written.sha256).toBe(createHash('sha256').update('the installer bytes').digest('hex'));
    expect(readFileSync(written.file, 'utf8')).toBe(`${written.sha256}  ${plan.installerName}\n`);
  });
});

describe('verifyInstaller', () => {
  /** A bundle with one file per folder and a matching `win-unpacked/resources`, plus an installer of `size`. */
  const build = (size: number) => {
    const plan = freshPlan();
    for (const folder of OUT_FOLDERS) {
      put(join(plan.bundleDir, folder, 'f.txt'), folder);
      put(join(plan.unpackedResources, folder, 'f.txt'), folder);
    }
    for (const name of [...readdirSync(UNINSTALL_SCRIPTS), 'pinned-sha256.json']) {
      put(join(plan.unpackedResources, 'uninstall', name), name);
    }
    put(plan.configFile, configContent(plan));
    const installer = join(plan.distDir, plan.installerName);
    put(installer, '');
    truncateSync(installer, size);
    return { plan, installer };
  };

  it('accepts an installer of a plausible size whose resources mirror the bundle', () => {
    const { plan, installer } = build(MIN_INSTALLER_BYTES + 1);
    expect(verifyInstaller(plan)).toEqual({ file: installer, bytes: MIN_INSTALLER_BYTES + 1 });
  });

  it('refuses a missing installer, a tiny one and resources that lost or changed a file', () => {
    const missing = build(MIN_INSTALLER_BYTES + 1);
    rmSync(join(missing.plan.distDir, missing.plan.installerName));
    expect(() => verifyInstaller(missing.plan)).toThrow(/not written/);

    expect(() => verifyInstaller(build(10).plan)).toThrow(/only 10 bytes/);

    const lost = build(MIN_INSTALLER_BYTES + 1);
    rmSync(join(lost.plan.unpackedResources, 'node_modules', 'f.txt'));
    expect(() => verifyInstaller(lost.plan)).toThrow(/resources\/node_modules differs/);

    const resized = build(MIN_INSTALLER_BYTES + 1);
    put(join(resized.plan.unpackedResources, 'node', 'f.txt'), 'longer than before');
    expect(() => verifyInstaller(resized.plan)).toThrow(/resources\/node differs/);

    const wizardless = build(MIN_INSTALLER_BYTES + 1);
    rmSync(join(wizardless.plan.unpackedResources, 'uninstall', 'offer.ts'));
    expect(() => verifyInstaller(wizardless.plan)).toThrow(/uninstall\/offer\.ts is missing/);
  });

  it('refuses a win-unpacked path deeper than the packed files the folder page’s limit was taken from', () => {
    const deeper = build(MIN_INSTALLER_BYTES + 1);
    put(join(deeper.plan.unpackedDir, 'locales', 'x'.repeat(150), 'y.pak'), 'x');
    expect(() => verifyInstaller(deeper.plan)).toThrow(/deeper than the packed files/);
  });

  it('refuses a top-level name of win-unpacked that the uninstaller would leave behind', () => {
    const extra = build(MIN_INSTALLER_BYTES + 1);
    put(join(extra.plan.unpackedDir, 'new-in-electron.dll'), 'x');
    expect(() => verifyInstaller(extra.plan)).toThrow(/new-in-electron\.dll.*guards\.nsh/);
  });
});

describe('prepareBundle', () => {
  it('reuses an earlier bundle when asked and refuses one that is not there', () => {
    const plan = freshPlan();
    expect(() => {
      prepareBundle(plan, true);
    }).toThrow(/holds no bundle/);
    put(join(plan.bundleDir, 'server', 'runtime-layout.json'), '{}');
    expect(() => {
      prepareBundle(plan, true);
    }).not.toThrow();
  });
});

describe('loadSetup', () => {
  const REPO = join(import.meta.dirname, '..', '..');
  const folders = { out: join(scratch, 'o'), bundle: join(scratch, 'b') };

  it('reads the repo and plans for the pinned electron, studio version and pnpm', () => {
    // A worktree has no corepack cache of its own: COREPACK_HOME names the main tree's.
    const corepack = process.env.COREPACK_HOME;
    const env = {
      TEMP: 'E:\\t',
      TMP: 'E:\\t',
      ...(corepack === undefined ? {} : { COREPACK_HOME: corepack }),
    };
    const { plan, pnpm } = loadSetup(REPO, env, folders);
    expect(plan.electronVersion).toMatch(/^\d+\.\d+\.\d+$/);
    expect(plan.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(plan.outDir).toBe(folders.out);
    expect(pnpm).toMatch(/pnpm-native\.exe$/);
  });

  it('refuses a TEMP on C: before reading anything', () => {
    expect(() => loadSetup(REPO, { TEMP: 'C:\\t', TMP: 'E:\\t' }, folders)).toThrow(/TEMP/);
  });
});
