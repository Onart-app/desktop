import { spawn } from 'node:child_process';
import { getEventListeners } from 'node:events';

import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { makeCommandRunner } from './command-runner.ts';

import type { CommandSpec } from './types.ts';

/** A spec for a harmless Node child: the test's own `node.exe` running an inline script. */
const nodeSpec = (script: string, extra: Partial<CommandSpec> = {}): CommandSpec => ({
  command: process.execPath,
  args: ['-e', script],
  cwd: process.cwd(),
  env: { TEST_VALUE: 'from the spec' },
  ...extra,
});

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const SLEEP = 'setInterval(() => {}, 1000)';

describe('makeCommandRunner', () => {
  it('runs with exactly the given environment and reports lines and tails', async () => {
    const lines: string[] = [];
    const script =
      "console.log('a'); console.error('b'); console.log(process.env.TEST_VALUE, Object.keys(process.env).length > 0)";
    const result = await makeCommandRunner()(
      nodeSpec(script, { onLine: (stream, line) => lines.push(`${stream}:${line}`) }),
    );
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('from the spec true');
    expect(result.stderr.trim()).toBe('b');
    // each stream keeps its order; the order across two pipes is the OS scheduler's
    expect(lines.filter((line) => line.startsWith('stdout:'))).toEqual([
      'stdout:a',
      'stdout:from the spec true',
    ]);
    expect(lines.filter((line) => line.startsWith('stderr:'))).toEqual(['stderr:b']);
  });

  it('resolves a non-zero exit and keeps only the tail of long output', async () => {
    const result = await makeCommandRunner({ tailChars: 10 })(
      nodeSpec("console.log('x'.repeat(100) + 'END'); process.exit(3)"),
    );
    expect(result.code).toBe(3);
    expect(result.stdout.trim().endsWith('END')).toBe(true);
    expect(result.stdout.length).toBeLessThanOrEqual(10);
  });

  it('rejects a command that cannot start', async () => {
    const run = makeCommandRunner();
    await expect(
      run({ ...nodeSpec('0'), command: 'onart-no-such-command.exe' }),
    ).rejects.toMatchObject({ code: 'ENGINE_FAILED' });
  });

  it('does not start when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const lines: string[] = [];
    await expect(
      makeCommandRunner()(
        nodeSpec("console.log('ran')", {
          signal: controller.signal,
          onLine: (_stream, line) => lines.push(line),
        }),
      ),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(lines).toEqual([]);
  });

  it('on abort stops the child it started and its descendants, nothing else', async () => {
    const bystander = spawn(process.execPath, ['-e', SLEEP], { stdio: 'ignore' });
    const pids: number[] = [];
    const controller = new AbortController();
    const script = `const c = require('child_process').spawn(process.execPath, ['-e', '${SLEEP}'], { stdio: 'ignore' });
console.log(process.pid, c.pid); ${SLEEP}`;
    // Set once both were seen gone: a pid alive after that belongs to a stranger and is left alone.
    let seenGone = false;
    try {
      const running = makeCommandRunner()(
        nodeSpec(script, {
          signal: controller.signal,
          onLine: (_stream, line) => pids.push(...line.split(' ').map(Number)),
        }),
      );
      const settled = running.catch((error: unknown) => error);
      await waitFor(() => pids.length === 2, 'both children to start');
      expect(pids.every(alive)).toBe(true);

      controller.abort();

      expect(await settled).toMatchObject({ code: 'CANCELLED' });
      await waitFor(() => pids.every((pid) => !alive(pid)), 'both children to end');
      seenGone = true;
      expect(alive(bystander.pid ?? 0)).toBe(true);
    } finally {
      bystander.kill();
      if (!seenGone) for (const pid of pids) if (alive(pid)) process.kill(pid);
    }
  });

  it('ends nothing when the abort comes after the child exited but before its pipes closed', async () => {
    const killed: number[] = [];
    const controller = new AbortController();
    // The child exits at once; a grandchild keeps the pipes open until the test ends it, so `close` is late.
    const script = `const c = require('child_process').spawn(process.execPath, ['-e', '${SLEEP}'], { stdio: ['ignore', 'inherit', 'inherit'], detached: true });
c.unref(); console.log(process.pid, c.pid)`;
    const pids: number[] = [];
    const run = makeCommandRunner({
      killTree: (pid) => {
        killed.push(pid);
        return Promise.resolve();
      },
    });
    const running = run(
      nodeSpec(script, {
        signal: controller.signal,
        onLine: (_stream, line) => pids.push(...line.split(' ').map(Number)),
      }),
    );
    let settled = false;
    void running.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );
    await waitFor(() => pids.length === 2, 'the child to report itself and its grandchild');
    // The runner drops its abort listener at the child's `exit`: that is the signal the child is gone.
    await waitFor(
      () => getEventListeners(controller.signal, 'abort').length === 0,
      'the runner to see the child exit',
    );
    // The grandchild still holds the pipes, so `close` has not come: the listener went at `exit`.
    expect(settled).toBe(false);

    controller.abort();
    expect(killed).toEqual([]);

    // the grandchild ends: the pipes close and the run answers
    process.kill(pids[1] ?? 0);
    expect(await running).toMatchObject({ code: 0 });
    expect(killed).toEqual([]);
  });

  it('asks the kill hook for the one child PID it spawned', async () => {
    const killed: number[] = [];
    const controller = new AbortController();
    const run = makeCommandRunner({
      killTree: (pid) => {
        killed.push(pid);
        process.kill(pid);
        return Promise.resolve();
      },
    });
    const started: string[] = [];
    const settled = run(
      nodeSpec(`console.log('up'); ${SLEEP}`, {
        signal: controller.signal,
        onLine: (_stream, line) => started.push(line),
      }),
    ).catch((e: unknown) => e);
    await waitFor(() => started.length === 1, 'the child to start');
    controller.abort();
    expect(await settled).toMatchObject({ code: 'CANCELLED' });
    expect(killed).toHaveLength(1);
    expect(alive(killed[0] ?? 0)).toBe(false);
  });
});
