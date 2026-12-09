import { describe, expect, it } from 'vitest';

import { flush, world } from '../../testing/llm-runtime-world.ts';

// The helper's start flags reach the next start, a change of them ends a running server once no call holds it, and the
// engine's files move only in a turn of the lane with the server ended.

describe('the helper’s start flags and the engine’s switch', () => {
  it('starts with the flags it is given at each spawn, after the studio’s own words', async () => {
    let flags: readonly string[] = ['--flash-attn', 'on'];
    const w = world({}, { extraArgs: () => Promise.resolve(flags) });
    await w.runtime.load();
    const first = w.llama.runs[0]?.launch.args ?? [];
    expect(first.slice(-2)).toEqual(['--flash-attn', 'on']);
    expect(first).toContain('--alias');

    flags = ['-t', '4'];
    await w.runtime.unload();
    await w.runtime.load();
    expect(w.llama.runs[1]?.launch.args.slice(-2)).toEqual(['-t', '4']);
  });

  it('ends a running server once the call that holds it is over, parks it, and the next call starts it with the new flags', async () => {
    let flags: readonly string[] = [];
    const w = world({}, { extraArgs: () => Promise.resolve(flags) });
    await w.runtime.load();

    let finish!: (answer: string) => void;
    const call = w.callHelper(1, () => new Promise<string>((resolve) => (finish = resolve)));
    await flush();
    flags = ['--flash-attn', 'off'];
    const applied = w.runtime.applyFlags();
    await flush();
    expect(w.llama.runs[0]?.exited).toBe(false); // a call holds the helper: it is not ended under it

    finish('answer');
    expect(await call).toBe('answer');
    await applied;
    expect(w.llama.runs[0]?.exited).toBe(true);
    expect(w.runtime.parked()).toBe(true);

    await w.callHelper(2);
    expect(w.llama.runs[1]?.launch.args.slice(-2)).toEqual(['--flash-attn', 'off']);
  });

  it('starts nothing when the server does not run: the flags are only stored (nothing loads by itself)', async () => {
    const w = world();
    await w.runtime.applyFlags();
    expect(w.llama.runs).toHaveLength(0);
    expect(w.runtime.parked()).toBe(false);
  });

  it('runs the engine’s switch with the server ended, in the lane’s turn, and leaves it off after', async () => {
    const w = world();
    await w.runtime.load();
    let stoppedWhenMoving: boolean | undefined;

    await w.runtime.withServerStopped('llama.cpp', () => {
      stoppedWhenMoving = w.llama.runs[0]?.exited;
      return Promise.resolve();
    });

    expect(stoppedWhenMoving).toBe(true);
    expect(w.runtime.parked()).toBe(false);
    expect(w.runtime.status().state).toBe('stopped');
    expect(w.llama.runs).toHaveLength(1); // nothing started it again
  });

  it('looks again once the switch settles: an engine that lands under a chosen model is no longer no-engine, and nothing starts', async () => {
    const w = world();
    w.exists.value = false;
    await w.runtime.boot();
    expect(w.runtime.status().state).toBe('no-engine');

    await w.runtime.withServerStopped('llama.cpp', () => {
      w.exists.value = true;
      return Promise.resolve();
    });

    expect(w.runtime.status().state).toBe('stopped');
    expect(w.statuses.at(-1)?.state).toBe('stopped'); // published, not only readable
    expect(w.llama.runs).toHaveLength(0);
  });

  it('looks again after a switch that failed too, and not once the runtime stopped', async () => {
    const w = world();
    w.exists.value = false;
    await w.runtime.boot();
    await expect(
      w.runtime.withServerStopped('llama.cpp', () => {
        w.exists.value = true;
        return Promise.reject(new Error('switch failed'));
      }),
    ).rejects.toThrow('switch failed');
    expect(w.runtime.status().state).toBe('stopped');

    await w.runtime.stop();
    w.exists.value = false;
    await w.runtime.withServerStopped('llama.cpp', () => Promise.resolve());
    expect(w.runtime.status().state).not.toBe('no-engine');
  });

  it('waits for a call that holds the helper before it ends the server for the switch', async () => {
    const w = world();
    await w.runtime.load();
    let finish!: (answer: string) => void;
    const call = w.callHelper(1, () => new Promise<string>((resolve) => (finish = resolve)));
    await flush();
    let moved = false;
    const switching = w.runtime.withServerStopped('llama.cpp', () => {
      moved = true;
      return Promise.resolve();
    });
    await flush();
    expect(moved).toBe(false);
    expect(w.llama.runs[0]?.exited).toBe(false);

    finish('done');
    await call;
    await switching;
    expect(moved).toBe(true);
    expect(w.llama.runs[0]?.exited).toBe(true);
  });
});
