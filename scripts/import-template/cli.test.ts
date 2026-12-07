import { mkdtemp, mkdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { runCli, workDirOf } from './cli.ts';

import type { CliDeps } from './cli.ts';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function deps(
  over: Partial<CliDeps> = {},
): Promise<{ deps: CliDeps; out: string[]; err: string[]; repoDir: string }> {
  const repoDir = await mkdtemp(join(tmpdir(), 'cli-'));
  dirs.push(repoDir);
  const out: string[] = [];
  const err: string[] = [];
  return {
    repoDir,
    out,
    err,
    deps: {
      repoDir,
      fetch: () => Promise.resolve(new Response('nope', { status: 503 })),
      run: () => Promise.resolve({ code: 0, stdout: '', stderr: '' }),
      info: {
        describe: () => Promise.resolve(undefined),
        portOwner: () => Promise.resolve(undefined),
        tree: () => Promise.resolve([]),
        terminate: () => Promise.resolve('gone' as const),
      },
      lookup: () => Promise.reject(new Error('no network in this test')),
      search: () => Promise.reject(new Error('no network in this test')),
      systemRoot: 'C:\\Windows',
      out: (line) => out.push(line),
      err: (line) => err.push(line),
      ...over,
    },
  };
}

describe('runCli', () => {
  it('prints the usage and exits 2 for no command, an unknown one, and import or validate without an id', async () => {
    for (const argv of [[], ['bogus'], ['import'], ['validate']]) {
      const t = await deps();
      expect(await runCli(argv, t.deps)).toBe(2);
      expect(t.err[0]).toContain('usage: node scripts/import-template.ts');
    }
  });

  it('exits 1 with the reason when the wheels cannot be fetched, and removes its folder', async () => {
    const t = await deps();
    const work = workDirOf(t.repoDir);
    await mkdir(work, { recursive: true });
    expect(await runCli(['survey'], t.deps)).toBe(1);
    expect(t.err.join('\n')).toContain('PyPI answered 503');
    await expect(stat(work)).rejects.toThrow();
  });

  it('keeps the folder with --keep-cache', async () => {
    const t = await deps();
    const work = workDirOf(t.repoDir);
    await mkdir(work, { recursive: true });
    expect(await runCli(['survey', '--keep-cache'], t.deps)).toBe(1);
    expect((await stat(work)).isDirectory()).toBe(true);
  });
});
