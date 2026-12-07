import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { sha256Of } from '../build-app/steps.ts';
import { SHELL_DEFINES } from '../build-app/plan.ts';
import { shellDevPlan, shellLaunch, viteLaunch } from './plan.ts';
import { ensureBundle, ensureElectron, ensureVite, launchShell, sourceHash } from './steps.ts';

import type { ProcessLook } from '../../apps/shell/src/process-look.ts';
import type { BuildPlan } from '../build-app/plan.ts';
import type { ShellDevPlan } from './plan.ts';

let repo: string;
beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'shell-dev-'));
});
afterEach(() => {
  rmSync(repo, { recursive: true, force: true, maxRetries: 5 });
});

const write = (path: string, text: string): void => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, text);
};
const names = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).sort() : []);

describe('sourceHash', () => {
  const seed = (): void => {
    write(join(repo, 'apps', 'shell', 'src', 'shell.ts'), 'a');
    write(join(repo, 'apps', 'shell', 'src', 'shell.test.ts'), 't');
    write(join(repo, 'apps', 'shell', 'src', 'testing', 'fakes.ts'), 'f');
    write(join(repo, 'packages', 'contracts', 'src', 'api.ts'), 'c');
    write(join(repo, 'scripts', 'build-app', 'plan.ts'), 'p');
    write(join(repo, 'scripts', 'build-app', 'bundle.ts'), 'b');
    write(join(repo, 'pnpm-lock.yaml'), 'l');
  };

  it('is stable, follows the shell, contracts, bundler and lockfile, and ignores tests and fakes', async () => {
    seed();
    const first = await sourceHash(repo, '44.8.0');
    expect(await sourceHash(repo, '44.8.0')).toBe(first);
    write(join(repo, 'apps', 'shell', 'src', 'shell.test.ts'), 'changed');
    write(join(repo, 'apps', 'shell', 'src', 'testing', 'fakes.ts'), 'changed');
    expect(await sourceHash(repo, '44.8.0')).toBe(first);
    for (const file of [
      ['apps', 'shell', 'src', 'shell.ts'],
      ['packages', 'contracts', 'src', 'api.ts'],
      ['scripts', 'build-app', 'bundle.ts'],
      ['pnpm-lock.yaml'],
    ]) {
      const path = join(repo, ...file);
      const before = readFileSync(path, 'utf8');
      write(path, `${before}!`);
      expect(await sourceHash(repo, '44.8.0')).not.toBe(first);
      write(path, before);
    }
    expect(await sourceHash(repo, '44.9.0')).not.toBe(first);
  });

  it('follows the repo folder: the bundle’s marker names it, so a renamed repo builds anew', async () => {
    seed();
    const moved = join(repo, 'moved');
    cpSync(join(repo, 'apps'), join(moved, 'apps'), { recursive: true });
    cpSync(join(repo, 'packages'), join(moved, 'packages'), { recursive: true });
    cpSync(join(repo, 'scripts'), join(moved, 'scripts'), { recursive: true });
    cpSync(join(repo, 'pnpm-lock.yaml'), join(moved, 'pnpm-lock.yaml'));
    expect(await sourceHash(moved, '44.8.0')).not.toBe(await sourceHash(repo, '44.8.0'));
  });

  it('copes with a missing source folder', async () => {
    expect(await sourceHash(repo, '1.0.0')).toMatch(/^[0-9a-f]{12}$/);
  });
});

describe('ensureElectron', () => {
  const ZIP = 'electron-v44.8.0-win32-x64.zip';
  const plan = (): ShellDevPlan => shellDevPlan(repo, '44.8.0', 'h', { pid: 7 });
  const cacheZip = async (text = 'zip bytes'): Promise<string> => {
    const file = join(repo, '.cache', 'electron', 'abc', ZIP);
    write(file, text);
    return sha256Of(file);
  };
  const unpacks =
    (calls: string[]) =>
    (zip: string, dest: string): Promise<void> => {
      calls.push(zip);
      write(join(dest, 'electron.exe'), 'exe');
      return Promise.resolve();
    };

  it('checks the zip against the checksum, unpacks it and renames the folder into place', async () => {
    const sha = await cacheZip();
    const calls: string[] = [];
    expect(await ensureElectron(plan(), sha, unpacks(calls))).toEqual({ reused: false });
    expect(calls).toEqual([join(repo, '.cache', 'electron', 'abc', ZIP)]);
    expect(existsSync(plan().electronExe)).toBe(true);
    expect(names(join(repo, '.cache', 'electron-dist'))).toEqual(['44.8.0']);
  });

  it('reuses an unpacked Electron without touching the zip', async () => {
    write(plan().electronExe, 'exe');
    const calls: string[] = [];
    expect(await ensureElectron(plan(), 'x', unpacks(calls))).toEqual({ reused: true });
    expect(calls).toEqual([]);
  });

  it('refuses a zip whose sha256 differs and unpacks nothing', async () => {
    await cacheZip();
    const calls: string[] = [];
    await expect(ensureElectron(plan(), 'f'.repeat(64), unpacks(calls))).rejects.toThrow(/sha256/);
    expect(calls).toEqual([]);
    expect(existsSync(join(repo, '.cache', 'electron-dist'))).toBe(false);
  });

  it('says so when the zip is not in the cache', async () => {
    await expect(ensureElectron(plan(), 'x', unpacks([]))).rejects.toThrow(/not in .*electron/);
    mkdirSync(join(repo, '.cache', 'electron', 'abc'), { recursive: true });
    await expect(ensureElectron(plan(), 'x', unpacks([]))).rejects.toThrow(/not in/);
  });

  it('leaves no half-unpacked folder when the unpack fails or the zip has no electron.exe', async () => {
    const sha = await cacheZip();
    await expect(
      ensureElectron(plan(), sha, (_zip, dest) => {
        write(join(dest, 'partial.dll'), 'x');
        return Promise.reject(new Error('disk full'));
      }),
    ).rejects.toThrow(/disk full/);
    await expect(ensureElectron(plan(), sha, () => Promise.resolve())).rejects.toThrow(
      /no electron\.exe/,
    );
    expect(names(join(repo, '.cache', 'electron-dist'))).toEqual([]);
  });

  it('refuses a finished-looking folder that has no electron.exe instead of taking it for done', async () => {
    const sha = await cacheZip();
    write(join(plan().electronDist, 'junk.txt'), 'x');
    await expect(ensureElectron(plan(), sha, unpacks([]))).rejects.toThrow(/no electron\.exe/);
    expect(existsSync(join(plan().electronDist, 'junk.txt'))).toBe(true);
    expect(names(join(repo, '.cache', 'electron-dist'))).toEqual(['44.8.0']);
  });
});

describe('ensureBundle', () => {
  const plan = (pid = 7): ShellDevPlan => shellDevPlan(repo, '44.8.0', 'abc123def456', { pid });
  /** A bundler that writes the two files into the plan's shell folder, and records what it was told. */
  const bundler =
    (seen: { define?: Readonly<Record<string, string>>; out?: string }) =>
    (build: BuildPlan, define: Readonly<Record<string, string>>): Promise<string[]> => {
      seen.define = define;
      seen.out = build.outDir;
      write(join(build.shell.dir, 'main.mjs'), 'main');
      write(join(build.shell.dir, 'preload.cjs'), 'preload');
      return Promise.resolve(['main.mjs', 'preload.cjs']);
    };

  it('builds with the dev constants into a private folder and renames it into place with the marker', async () => {
    const seen: { define?: Readonly<Record<string, string>>; out?: string } = {};
    expect(await ensureBundle(plan(), bundler(seen))).toEqual({ reused: false });
    expect(seen.define).toBe(SHELL_DEFINES.dev);
    expect(seen.out).toBe(plan().bundleBuild);
    const dir = plan().bundleDir;
    expect(names(dir)).toEqual(['dev-layout.json', 'shell']);
    expect(names(join(dir, 'shell'))).toEqual(['main.mjs', 'preload.cjs']);
    expect(JSON.parse(readFileSync(join(dir, 'dev-layout.json'), 'utf8'))).toEqual({
      layout: 'dev',
      repo,
      build: 'dev',
    });
    expect(names(join(repo, '.cache', 'shell-dev'))).toEqual(['abc123def456']);
  });

  it('reuses a finished bundle: nothing is rebuilt or rewritten', async () => {
    await ensureBundle(plan(), bundler({}));
    const before = readFileSync(join(plan().bundleDir, 'shell', 'main.mjs'), 'utf8');
    write(join(plan().bundleDir, 'shell', 'main.mjs'), 'edited by a running shell?');
    let runs = 0;
    expect(
      await ensureBundle(plan(2), () => {
        runs += 1;
        return Promise.resolve([]);
      }),
    ).toEqual({ reused: true });
    expect(runs).toBe(0);
    expect(before).toBe('main');
    expect(readFileSync(join(plan().bundleDir, 'shell', 'main.mjs'), 'utf8')).toBe(
      'edited by a running shell?',
    );
  });

  /** Old bundle folders `000000000001`, `000000000002`, …, the n-th last used `daysAgo[n - 1]` days ago. */
  const stamp = (daysAgo: readonly number[]): string => {
    const root = join(repo, '.cache', 'shell-dev');
    daysAgo.forEach((days, i) => {
      const name = String(i + 1).padStart(12, '0');
      write(join(root, name, 'shell', 'main.mjs'), 'old');
      const when = new Date(Date.now() - days * 86_400_000);
      utimesSync(join(root, name), when, when);
    });
    return root;
  };

  it('keeps the newest three bundles by use, and nothing that is not a bundle folder', async () => {
    const root = stamp([5, 4, 3, 1]);
    write(join(root, 'boot', 'x'), 'boot');
    await ensureBundle(plan(), bundler({}));
    expect(names(root)).toEqual(['000000000003', '000000000004', 'abc123def456', 'boot'].sort());
  });

  it('never prunes the bundle a live shell’s record names, and prunes it once that shell is gone', async () => {
    const root = stamp([5, 4, 3]);
    const data = join(repo, 'data');
    const facts = { startedAt: '2026-11-14T08:00:00.000Z', exePath: 'E:/Studio/electron.exe' };
    const bundleDir = join(root, '000000000001');
    write(
      join(data, 'run', 'shell.json'),
      JSON.stringify({ pid: 42, facts, recordedAt: facts.startedAt, bundleDir }),
    );
    const live: ProcessLook = {
      alive: (pid) => pid === 42,
      describe: () => Promise.resolve(facts),
    };
    await ensureBundle(plan(), bundler({}), { dataDirs: [data], look: live });
    expect(names(root)).toEqual(['000000000001', '000000000002', '000000000003', 'abc123def456']);
    const gone: ProcessLook = { alive: () => false, describe: () => Promise.resolve(undefined) };
    await ensureBundle(plan(2), bundler({}), { dataDirs: [data], look: gone });
    expect(names(root)).toEqual(['000000000002', '000000000003', 'abc123def456']);
  });

  it('removes its private folder and publishes nothing when the bundler fails or misses a file', async () => {
    await expect(
      ensureBundle(plan(), () => {
        write(join(plan().bundleBuild, 'shell', 'main.mjs'), 'half');
        return Promise.reject(new Error('rolldown failed'));
      }),
    ).rejects.toThrow(/rolldown failed/);
    await expect(ensureBundle(plan(), () => Promise.resolve([]))).rejects.toThrow(/missing a file/);
    expect(names(join(repo, '.cache', 'shell-dev'))).toEqual([]);
  });

  it('refuses an incomplete final folder and leaves it alone', async () => {
    write(join(plan().bundleDir, 'shell', 'main.mjs'), 'x');
    await expect(ensureBundle(plan(), bundler({}))).rejects.toThrow(/incomplete/);
    expect(names(join(plan().bundleDir, 'shell'))).toEqual(['main.mjs']);
  });

  it('two runs of one hash end with one finished bundle: the loser keeps the winner’s and cleans up', async () => {
    const a = ensureBundle(plan(1), bundler({}));
    const b = ensureBundle(plan(2), bundler({}));
    const results = await Promise.allSettled([a, b]);
    expect(results.every((result) => result.status === 'fulfilled')).toBe(true);
    expect(names(join(repo, '.cache', 'shell-dev'))).toEqual(['abc123def456']);
    expect(names(plan().bundleDir)).toEqual(['dev-layout.json', 'shell']);
  });
});

describe('launchShell', () => {
  const launch = shellLaunch(
    shellDevPlan('E:\\MyStudio', '44.8.0', 'h', { pid: 1 }),
    { dataDir: 'E:\\d', agentPort: 9260, hmr: false },
    {},
  );

  it('starts the shell detached with no stdio, unreferenced, and returns its PID', () => {
    const calls: unknown[] = [];
    let unref = 0;
    const pid = launchShell(launch, (command, args, options) => {
      calls.push({ command, args, options });
      return {
        pid: 4321,
        unref: () => {
          unref += 1;
        },
      };
    });
    expect(pid).toBe(4321);
    expect(unref).toBe(1);
    expect(calls).toEqual([
      {
        command: launch.command,
        args: launch.args,
        options: { cwd: launch.cwd, env: launch.env, detached: true, stdio: 'ignore' },
      },
    ]);
  });

  it('fails when the process did not start', () => {
    expect(() => launchShell(launch, () => ({ pid: undefined, unref: () => undefined }))).toThrow(
      /could not start/,
    );
  });
});

describe('ensureVite', () => {
  const planOf = (): ShellDevPlan => shellDevPlan(repo, '44.8.0', 'h', { pid: 1 });
  const launchOf = (plan: ShellDevPlan) =>
    viteLaunch(plan, 'E:\\node.exe', 'http://127.0.0.1:9240', { PATH: 'p' });
  const seedVite = (plan: ShellDevPlan): void => {
    write(plan.viteJs, '// vite');
  };
  const fakeSpawn = (calls: unknown[]) => {
    return (command: string, args: readonly string[], options: unknown) => {
      calls.push({ command, args, options });
      return { pid: 777, unref: () => undefined };
    };
  };
  const noSleep = (): Promise<void> => Promise.resolve();
  const record = (plan: ShellDevPlan, pid: number, target: string): void => {
    write(plan.vitePidFile, `${JSON.stringify({ pid, target })}\n`);
  };

  it('reuses the server it started for the same studio and starts nothing', async () => {
    const plan = planOf();
    record(plan, 555, 'http://127.0.0.1:9240');
    const calls: unknown[] = [];
    const result = await ensureVite(plan, launchOf(plan), {
      probe: () => Promise.resolve(true),
      spawn: fakeSpawn(calls),
      alive: () => true,
    });
    expect(result).toEqual({ reused: true, pid: 555 });
    expect(calls).toEqual([]);
  });

  it('refuses a server that proxies to another studio, and names its PID', async () => {
    const plan = planOf();
    record(plan, 555, 'http://127.0.0.1:9300');
    const calls: unknown[] = [];
    await expect(
      ensureVite(plan, launchOf(plan), {
        probe: () => Promise.resolve(true),
        spawn: fakeSpawn(calls),
        alive: () => true,
      }),
    ).rejects.toThrow(/PID 555.*9300.*not to.*9240/);
    expect(calls).toEqual([]);
  });

  it.each([
    ['there is no record', undefined],
    ['its process is gone', { pid: 555, alive: false }],
  ])('refuses a server it did not start (%s)', async (_name, state) => {
    const plan = planOf();
    if (state !== undefined) record(plan, state.pid, 'http://127.0.0.1:9240');
    await expect(
      ensureVite(plan, launchOf(plan), {
        probe: () => Promise.resolve(true),
        spawn: fakeSpawn([]),
        alive: () => state?.alive ?? false,
      }),
    ).rejects.toThrow(/did not start/);
  });

  it('starts it detached with its output in the log, records the PID, and waits until it answers', async () => {
    const plan = planOf();
    seedVite(plan);
    const calls: { command: string; args: string[]; options: Record<string, unknown> }[] = [];
    let probes = 0;
    const result = await ensureVite(plan, launchOf(plan), {
      probe: () => {
        probes += 1;
        return Promise.resolve(probes >= 4);
      },
      spawn: fakeSpawn(calls),
      sleep: noSleep,
    });
    expect(result).toEqual({ reused: false, pid: 777 });
    expect(probes).toBe(4);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.command).toBe('E:\\node.exe');
    expect(calls[0]?.args).toEqual([plan.viteJs]);
    expect(calls[0]?.options).toMatchObject({
      cwd: plan.webDir,
      detached: true,
      windowsHide: true,
    });
    expect(calls[0]?.options.stdio).toEqual(['ignore', expect.any(Number), expect.any(Number)]);
    expect(JSON.parse(readFileSync(plan.vitePidFile, 'utf8'))).toEqual({
      pid: 777,
      target: 'http://127.0.0.1:9240',
    });
    expect(existsSync(plan.viteLog)).toBe(true);
  });

  it('says where the log is when the server never answers', async () => {
    const plan = planOf();
    seedVite(plan);
    await expect(
      ensureVite(plan, launchOf(plan), {
        probe: () => Promise.resolve(false),
        spawn: fakeSpawn([]),
        sleep: noSleep,
        timeoutMs: 1000,
        intervalMs: 250,
      }),
    ).rejects.toThrow(/PID 777.*did not answer.*vite-dev\.log/);
  });

  it('fails clearly when Vite is not installed, and starts nothing', async () => {
    const plan = planOf();
    const calls: unknown[] = [];
    await expect(
      ensureVite(plan, launchOf(plan), {
        probe: () => Promise.resolve(false),
        spawn: fakeSpawn(calls),
      }),
    ).rejects.toThrow(/missing/);
    expect(calls).toEqual([]);
  });

  it('fails when the process did not start', async () => {
    const plan = planOf();
    seedVite(plan);
    await expect(
      ensureVite(plan, launchOf(plan), {
        probe: () => Promise.resolve(false),
        spawn: () => ({ pid: undefined, unref: () => undefined }),
      }),
    ).rejects.toThrow(/could not start/);
  });
});
