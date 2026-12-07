import { describe, expect, it } from 'vitest';

import { pruneOwnUvCache } from './uv-cache.ts';

import type { CommandSpec, RunCommand } from './types.ts';

const world = (uvCacheDir: string, exit = 0) => {
  const ran: CommandSpec[] = [];
  const run: RunCommand = (spec) => {
    ran.push(spec);
    return Promise.resolve({ code: exit, stdout: '', stderr: '' });
  };
  return { ran, options: { run, uvCacheDir, home: 'E:\\Engines\\comfy', env: {} } };
};

describe('pruning uv’s cache after a good install', () => {
  it('prunes the cache the studio made in the home and never the one he keeps on a drive of his own', async () => {
    const own = world('E:\\Engines\\comfy\\.uv-cache');
    const his = world('F:\\uvcache\\uv');

    expect(await pruneOwnUvCache(own.options)).toBe(true);
    expect(await pruneOwnUvCache(his.options)).toBe(false);

    expect(own.ran.map((spec) => spec.args)).toEqual([['cache', 'prune']]);
    expect(own.ran[0]?.env.UV_CACHE_DIR).toBe('E:\\Engines\\comfy\\.uv-cache');
    expect(his.ran).toEqual([]);
  });

  it('answers a failed prune without throwing: the install it follows stands', async () => {
    const failing = world('E:\\Engines\\comfy\\.uv-cache', 1);

    expect(await pruneOwnUvCache(failing.options)).toBe(false);
  });
});
