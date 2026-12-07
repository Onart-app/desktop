import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { shellResources } from '../../apps/shell/src/resources.ts';
import {
  AGENT_PORT_MAX,
  AGENT_PORT_MIN,
  HASH_SOURCES,
  combineHash,
  devMarkerContent,
  electronVersion,
  electronZipName,
  expectedZipSha,
  isHashed,
  isPrepareOnly,
  parseShellDevArgs,
  pickZip,
  planProblem,
  shellDevPlan,
  shellLaunch,
  studioOriginFor,
  viteLaunch,
} from './plan.ts';

const REPO = 'E:\\MyStudio';
const SHA = 'a'.repeat(64);

describe('isPrepareOnly', () => {
  it('is true for --prepare alone and nothing else', () => {
    expect(isPrepareOnly(['--prepare'])).toBe(true);
    expect(isPrepareOnly([])).toBe(false);
    expect(isPrepareOnly(['--prepare', '--data-dir', 'E:\\x'])).toBe(false);
    expect(isPrepareOnly(['--data-dir', 'E:\\x'])).toBe(false);
  });
});

describe('parseShellDevArgs', () => {
  it('takes an absolute data dir and an optional agent port', () => {
    expect(parseShellDevArgs(['--data-dir', 'E:\\MyStudio\\data', '--agent-port', '9260'])).toEqual(
      {
        dataDir: 'E:\\MyStudio\\data',
        agentPort: 9260,
        hmr: false,
      },
    );
    expect(parseShellDevArgs(['--data-dir', 'E:\\MyStudio\\data'])).toEqual({
      dataDir: 'E:\\MyStudio\\data',
      agentPort: undefined,
      hmr: false,
    });
  });

  it.each([
    [['--agent-port', '9260'], /--data-dir/],
    [['--data-dir', 'data'], /absolute/],
    [['--data-dir', 'C:\\x'], /C:/],
    [['--data-dir', 'E:\\d', '--agent-port', String(AGENT_PORT_MIN - 1)], /--agent-port/],
    [['--data-dir', 'E:\\d', '--agent-port', String(AGENT_PORT_MAX + 1)], /--agent-port/],
    [['--data-dir', 'E:\\d', '--agent-port', 'abc'], /--agent-port/],
    [['--data-dir', 'E:\\d', '--agent-port'], /argument missing|--agent-port/],
    [['--data-dir', 'E:\\d', '--nope'], /--nope/],
  ])('refuses %j', (argv, message) => {
    const result = parseShellDevArgs(argv);
    expect(result).toMatchObject({ error: expect.stringMatching(message) as unknown });
  });

  it('refuses an agent port at either end of the Figma range, whatever the agent range is', () => {
    for (const port of ['9223', '9232']) {
      expect(parseShellDevArgs(['--data-dir', 'E:\\d', '--agent-port', port]), port).toMatchObject({
        error: expect.stringMatching(/--agent-port/) as unknown,
      });
    }
  });

  it('accepts the whole agent range 9260-9269 and nothing beside it', () => {
    for (let port = AGENT_PORT_MIN; port <= AGENT_PORT_MAX; port += 1) {
      expect(
        parseShellDevArgs(['--data-dir', 'E:\\d', '--agent-port', String(port)]),
      ).toMatchObject({
        agentPort: port,
      });
    }
  });
});

describe('--hmr', () => {
  it('is off unless asked for, and a bare flag when it is', () => {
    expect(parseShellDevArgs(['--data-dir', 'E:\\d'])).toMatchObject({ hmr: false });
    expect(parseShellDevArgs(['--data-dir', 'E:\\d', '--hmr'])).toMatchObject({ hmr: true });
    expect(
      parseShellDevArgs(['--data-dir', 'E:\\d', '--agent-port', '9260', '--hmr']),
    ).toMatchObject({ hmr: true, agentPort: 9260 });
    expect(parseShellDevArgs(['--data-dir', 'E:\\d', '--hmr=yes'])).toHaveProperty('error');
  });

  it('takes the Electron zip and its unpacked versions from the shared cache, the rest from its own tree', () => {
    const plan = shellDevPlan(REPO, '44.8.0', 'abc123def456', {
      pid: 1,
      sharedCache: 'E:\\main\\.cache',
    });
    expect(plan.electronCache).toBe(join('E:\\main\\.cache', 'electron'));
    expect(plan.electronExe).toBe(
      join('E:\\main\\.cache', 'electron-dist', '44.8.0', 'electron.exe'),
    );
    expect(plan.viteLog.startsWith(join(REPO, '.cache'))).toBe(true);
  });

  it('is handed to the shell as --hmr, and only then', () => {
    const plan = shellDevPlan(REPO, '44.8.0', 'abc123def456', { pid: 1 });
    const on = shellLaunch(plan, { dataDir: 'E:\\d', agentPort: 9260, hmr: true }, {});
    expect(on.args.slice(-1)).toEqual(['--hmr']);
    const off = shellLaunch(plan, { dataDir: 'E:\\d', agentPort: 9260, hmr: false }, {});
    expect(off.args).not.toContain('--hmr');
  });

  it('starts Vite from apps/web with the pinned Node, proxying to the studio of the data folder', () => {
    const plan = shellDevPlan(REPO, '44.8.0', 'abc123def456', { pid: 1 });
    const launch = viteLaunch(plan, 'E:\\node.exe', 'http://127.0.0.1:9301', {
      PATH: 'p',
      TEMP: 'C:\\t',
      ONART_AGENT_SPA: '1',
    });
    expect(launch.command).toBe('E:\\node.exe');
    expect(launch.args).toEqual([
      join(REPO, 'apps', 'web', 'node_modules', 'vite', 'bin', 'vite.js'),
    ]);
    expect(launch.cwd).toBe(join(REPO, 'apps', 'web'));
    expect(launch.env).toEqual({
      PATH: 'p',
      TEMP: plan.tmpDir,
      TMP: plan.tmpDir,
      ONART_URL: 'http://127.0.0.1:9301',
    });
  });

  it('reads the studio’s port from the data folder’s config, else the default', () => {
    expect(studioOriginFor(undefined)).toBe('http://127.0.0.1:9240');
    expect(studioOriginFor(JSON.stringify({ ports: { server: 9301 } }))).toBe(
      'http://127.0.0.1:9301',
    );
    expect(studioOriginFor('not json')).toBe('http://127.0.0.1:9240');
  });

  it('keeps its logs and pid file in .cache, never on C:', () => {
    const plan = shellDevPlan(REPO, '44.8.0', 'abc123def456', { pid: 1 });
    expect(plan.viteLog).toBe(join(REPO, '.cache', 'vite-dev.log'));
    expect(plan.vitePidFile).toBe(join(REPO, '.cache', 'vite-dev.pid'));
  });
});

describe('electronVersion', () => {
  const yaml = [
    'packages:',
    '  - apps/*',
    '',
    'catalog:',
    "  '@types/node': 26.6.5",
    '  # pins 44.9.0; under a day old',
    '  electron: 44.8.0',
    '  eslint: 10.12.0',
    '',
    'overrides:',
    '  electron: 1.0.0',
    '',
  ].join('\n');

  it('reads the version from the catalog, not from another section', () => {
    expect(electronVersion(yaml)).toEqual({ version: '44.8.0' });
    expect(electronVersion(yaml.replace('44.8.0', '44.9.0  # bumped'))).toEqual({
      version: '44.9.0',
    });
    expect(electronVersion(yaml.replaceAll('\n', '\r\n'))).toEqual({ version: '44.8.0' });
  });

  it('reads the real workspace file', () => {
    const text = readFileSync(join(import.meta.dirname, '..', '..', 'pnpm-workspace.yaml'), 'utf8');
    expect(electronVersion(text)).toMatchObject({
      version: expect.stringMatching(/^\d+\.\d+\.\d+$/) as unknown,
    });
  });

  it('says so when the catalog does not pin electron', () => {
    expect(electronVersion('catalog:\n  eslint: 10.12.0\n')).toMatchObject({ error: /electron/ });
    expect(electronVersion('overrides:\n  electron: 1.0.0\n')).toMatchObject({ error: /electron/ });
  });
});

describe('the Electron zip', () => {
  it('is named as Electron’s releases and checksums.json name it', () => {
    expect(electronZipName('44.8.0')).toBe('electron-v44.8.0-win32-x64.zip');
  });

  it('takes the sha256 of the zip from checksums.json, and refuses a missing or malformed one', () => {
    const checksums = { 'electron-v44.8.0-win32-x64.zip': SHA, 'other.zip': 'nope' };
    expect(expectedZipSha(checksums, 'electron-v44.8.0-win32-x64.zip')).toEqual({ sha256: SHA });
    expect(expectedZipSha(checksums, 'electron-v44.9.0-win32-x64.zip')).toMatchObject({
      error: /no sha256/,
    });
    expect(expectedZipSha(checksums, 'other.zip')).toMatchObject({ error: /no sha256/ });
    expect(expectedZipSha(null, 'x.zip')).toMatchObject({ error: /no sha256/ });
    expect(expectedZipSha('text', 'x.zip')).toMatchObject({ error: /no sha256/ });
  });

  it('finds the zip in the cache folder that holds it', () => {
    const listing = [
      { folder: 'c1', files: ['electron-v1.0.0-win32-x64.zip'] },
      { folder: 'c2', files: ['SHASUMS', 'electron-v44.8.0-win32-x64.zip'] },
    ];
    expect(pickZip(listing, 'electron-v44.8.0-win32-x64.zip')).toBe(
      join('c2', 'electron-v44.8.0-win32-x64.zip'),
    );
    expect(pickZip(listing, 'electron-v9.9.9-win32-x64.zip')).toBeUndefined();
  });
});

describe('the dev marker', () => {
  it('says layout dev, the repo and build `dev`, and the shell’s own reader accepts it from its folder', () => {
    const plan = shellDevPlan(REPO, '44.8.0', 'abc123def456', { pid: 1 });
    const text = devMarkerContent(REPO);
    expect(JSON.parse(text)).toEqual({ layout: 'dev', repo: REPO, build: 'dev' });
    const marker = join(plan.bundleDir, plan.bundleFiles.marker);
    const shellDir = join(plan.bundleDir, 'shell');
    const chosen = shellResources(shellDir, {
      packaged: false,
      readText: (file) => (file === marker ? text : undefined),
      exists: () => false,
    });
    expect(chosen.dev).toBe(true);
    expect(chosen.resources.markerFile).toBe(marker);
    expect(chosen.resources.launcherMain).toBe(
      join(REPO, 'apps', 'server', 'src', 'launcher', 'main.ts'),
    );
  });
});

describe('the hash of the sources', () => {
  const second = { path: 'apps/shell/src/b.ts', sha256: '2' };
  const files = [{ path: 'apps/shell/src/a.ts', sha256: '1' }, second];

  it('is 12 hex digits, the same for the same sources in any order and spelling of the separators', () => {
    const hash = combineHash(files);
    expect(hash).toMatch(/^[0-9a-f]{12}$/);
    expect(combineHash([...files].reverse())).toBe(hash);
    expect(combineHash(files.map((f) => ({ ...f, path: f.path.replaceAll('/', '\\') })))).toBe(
      hash,
    );
  });

  it('changes with a content, a file, a name or the Electron version', () => {
    const hash = combineHash(files);
    expect(combineHash([{ path: 'apps/shell/src/a.ts', sha256: '9' }, second])).not.toBe(hash);
    expect(combineHash(files.slice(0, 1))).not.toBe(hash);
    expect(combineHash([{ path: 'x.ts', sha256: '1' }, second])).not.toBe(hash);
    expect(combineHash(files, ['electron 44.8.0'])).not.toBe(
      combineHash(files, ['electron 44.9.0']),
    );
  });

  it('covers the shell, the workspace code it bundles and the bundler, not tests, fakes or typings', () => {
    expect(HASH_SOURCES).toEqual(
      expect.arrayContaining(['apps/shell/src', 'packages/contracts/src', 'pnpm-lock.yaml']),
    );
    expect(isHashed('apps/shell/src/shell.ts')).toBe(true);
    expect(isHashed('apps/shell/src/shell.test.ts')).toBe(false);
    expect(isHashed('apps/shell/src/testing/fakes.ts')).toBe(false);
    expect(isHashed('apps/shell/src/build-flags.d.ts')).toBe(false);
    expect(isHashed('packages/contracts/src/api.ts')).toBe(true);
  });
});

describe('the plan', () => {
  const plan = shellDevPlan(REPO, '44.8.0', 'abc123def456', { pid: 77 });

  it('lays Electron and the bundle out under .cache, with private build folders beside the final ones', () => {
    expect(plan.electronDist).toBe(join(REPO, '.cache', 'electron-dist', '44.8.0'));
    expect(plan.electronExe).toBe(join(REPO, '.cache', 'electron-dist', '44.8.0', 'electron.exe'));
    expect(plan.electronUnpack).toBe(join(REPO, '.cache', 'electron-dist', '.unpack-44.8.0-77'));
    expect(plan.electronCache).toBe(join(REPO, '.cache', 'electron'));
    expect(plan.bundleDir).toBe(join(REPO, '.cache', 'shell-dev', 'abc123def456'));
    expect(plan.bundleBuild).toBe(join(REPO, '.cache', 'shell-dev', '.build-abc123def456-77'));
    expect(plan.tmpDir).toBe(join(REPO, '.cache', 'tmp'));
  });

  it('builds beside the final folder, so the rename stays on one volume', () => {
    expect(join(plan.bundleBuild, '..')).toBe(join(plan.bundleDir, '..'));
    expect(join(plan.electronUnpack, '..')).toBe(join(plan.electronDist, '..'));
  });

  it('refuses a repo on C:', () => {
    expect(planProblem(plan)).toBeUndefined();
    expect(planProblem(shellDevPlan('C:\\x', '1.0.0', 'h', { pid: 1 }))).toMatch(/C:/);
  });
});

describe('shellLaunch', () => {
  const plan = shellDevPlan(REPO, '44.8.0', 'abc123def456', { pid: 1 });

  it('starts electron.exe on the bundle’s main with the data dir and the agent port', () => {
    const launch = shellLaunch(
      plan,
      { dataDir: 'E:\\MyStudio\\data', agentPort: 9260, hmr: false },
      { PATH: 'p' },
    );
    expect(launch.command).toBe(plan.electronExe);
    expect(launch.args).toEqual([
      join(plan.bundleDir, 'shell', 'main.mjs'),
      '--data-dir',
      'E:\\MyStudio\\data',
      '--agent-port',
      '9260',
    ]);
    expect(launch.cwd).toBe(REPO);
  });

  it('leaves the port out when none was given', () => {
    const launch = shellLaunch(plan, { dataDir: 'E:\\d', agentPort: undefined, hmr: false }, {});
    expect(launch.args).toEqual([join(plan.bundleDir, 'shell', 'main.mjs'), '--data-dir', 'E:\\d']);
  });

  it('drops an instance token the starting shell holds (the user’s window makes its own)', () => {
    const launch = shellLaunch(
      plan,
      { dataDir: 'E:\\d', agentPort: 9260, hmr: false },
      { ONART_AGENT_TOKEN: 'stale', PATH: 'p' },
    );
    expect(launch.env).not.toHaveProperty('ONART_AGENT_TOKEN');
    expect(launch.env).toMatchObject({ PATH: 'p' });
  });

  it('puts TEMP and TMP on E: and drops ELECTRON_RUN_AS_NODE, keeping the rest', () => {
    const launch = shellLaunch(
      plan,
      { dataDir: 'E:\\d', agentPort: undefined, hmr: false },
      {
        TEMP: 'C:\\Users\\x\\Temp',
        TMP: 'C:\\Users\\x\\Temp',
        ELECTRON_RUN_AS_NODE: '1',
        PATH: 'p',
      },
    );
    expect(launch.env).toEqual({ TEMP: plan.tmpDir, TMP: plan.tmpDir, PATH: 'p' });
    expect(launch.env.TEMP?.startsWith('E:')).toBe(true);
  });
});
