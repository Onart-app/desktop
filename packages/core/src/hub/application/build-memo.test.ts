import { describe, expect, it, vi } from 'vitest';

import { makeBuildMemo } from './build-memo.ts';

describe('makeBuildMemo', () => {
  it('builds once for the same key and stamp, and again after a bump or another stamp', async () => {
    const memo = makeBuildMemo<number>();
    const build = vi.fn(() => Promise.resolve(1));
    await memo.get('a', 's1', build);
    await memo.get('a', 's1', build);
    expect(build).toHaveBeenCalledTimes(1);
    await memo.get('a', 's2', build);
    expect(build).toHaveBeenCalledTimes(2);
    memo.bump();
    await memo.get('a', 's2', build);
    expect(build).toHaveBeenCalledTimes(3);
  });

  it('lets two calls that meet share one build, and forgets a failed one', async () => {
    const memo = makeBuildMemo<number>();
    const build = vi.fn(() => Promise.resolve(1));
    await Promise.all([memo.get('a', 's', build), memo.get('a', 's', build)]);
    expect(build).toHaveBeenCalledTimes(1);
    const failing = vi.fn(() => Promise.reject(new Error('x')));
    await expect(memo.get('b', 's', failing)).rejects.toThrow('x');
    await expect(memo.get('b', 's', failing)).rejects.toThrow('x');
    expect(failing).toHaveBeenCalledTimes(2);
  });

  it('keeps a few keys and drops the oldest', async () => {
    const memo = makeBuildMemo<number>(2);
    const build = vi.fn(() => Promise.resolve(1));
    for (const key of ['a', 'b', 'c']) {
      await memo.get(key, 's', build);
    }
    expect(build).toHaveBeenCalledTimes(3);
    await memo.get('c', 's', build);
    await memo.get('b', 's', build);
    expect(build).toHaveBeenCalledTimes(3);
    await memo.get('a', 's', build);
    expect(build).toHaveBeenCalledTimes(4);
  });
});
