import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { env, put, removeScratch, world } from './uninstall-world.ts';
import { prefixOf, stopInstall } from './uninstall/stop.ts';

import type { Ran, Spawn } from './uninstall/stop.ts';

afterAll(removeScratch);

/** A fake for starting programs: the answers of the launcher's `status` and of the end-by-path step, and every call it was given. */
const fake = (answers: { status: string; left: string }) => {
  const calls: { file: string; args: readonly string[]; env: Readonly<Record<string, string>> }[] =
    [];
  const spawnFake: Spawn = (file, args, extra) => {
    calls.push({ file, args, env: extra });
    const isPowerShell = file.toLowerCase().endsWith('powershell.exe');
    const ran: Ran = isPowerShell
      ? { code: 0, out: `${answers.left}\r\n` }
      : { code: 0, out: args.includes('status') ? answers.status : '{}' };
    return ran;
  };
  return { calls, spawnFake };
};

/** An install with the launcher in place, as the app puts it. */
const installed = (name: string) => {
  const w = world(name);
  put(join(w.install, 'resources', 'server', 'launcher.mjs'), 'launcher');
  return w;
};

describe('the stop before any removal', () => {
  it('asks this install’s studio to go through its launcher with its data folder, then ends the rest by path', () => {
    const w = installed('stop-order');
    const { calls, spawnFake } = fake({ status: '{"state":"stopped"}', left: '0' });
    const done = stopInstall(w.install, env, [11, 12], spawnFake);
    expect(done.stopped).toBe(true);
    const node = join(w.install, 'resources', 'node', 'node.exe');
    const main = join(w.install, 'resources', 'server', 'launcher.mjs');
    expect(calls.slice(1, 4).map((call) => [call.file, ...call.args])).toEqual([
      [node, main, 'down', '--force', '--data-dir', w.data],
      [node, main, 'reap', '--data-dir', w.data],
      [node, main, 'status', '--data-dir', w.data],
    ]);
    // what runs from the install folder is ended by its folder (with the closing backslash, so a neighbour of a longer name is safe)
    expect(calls[4]?.env).toEqual({
      ONART_PREFIX: prefixOf(w.install),
      ONART_KEEP: '11,12',
      ONART_SPARE: '',
    });
    expect(prefixOf(w.install).endsWith('\\')).toBe(true);
    expect(calls[4]?.args.join(' ')).not.toMatch(/\bonart\b.*\.exe|-Name|taskkill/i);
  });

  it('ends the shell and its renderers before it asks the studio to go, and spares what runs from the resources folder then', () => {
    const w = installed('stop-shell-first');
    const { calls, spawnFake } = fake({ status: '{"state":"stopped"}', left: '0' });
    stopInstall(w.install, env, [11, 12], spawnFake);
    const first = calls[0];
    expect(first?.file.toLowerCase().endsWith('powershell.exe')).toBe(true);
    expect(first?.env).toEqual({
      ONART_PREFIX: prefixOf(w.install),
      ONART_KEEP: '11,12',
      ONART_SPARE: prefixOf(join(w.install, 'resources')),
    });
    expect(calls[1]?.args).toContain('down'); // the studio is stopped by its launcher only after the window is gone
  });

  it('names the programs that still run from the folder in the reason it gives', () => {
    const w = installed('stop-left-named');
    const named = join(w.install, 'Onart.exe');
    const spawnFake: Spawn = (file) => ({
      code: 0,
      out: file.toLowerCase().endsWith('powershell.exe') ? `${named}\r\n1\r\n` : '{}',
    });
    const done = stopInstall(w.install, env, [], spawnFake);
    expect(done.stopped).toBe(false);
    expect(done.left.join(' ')).toContain(named);
  });

  it('is not stopped while a program still runs from the folder, nor while the studio still answers', () => {
    const w = installed('stop-left');
    expect(
      stopInstall(w.install, env, [], fake({ status: '{}', left: '2' }).spawnFake).stopped,
    ).toBe(false);
    const running = fake({ status: '{"state":"running"}', left: '0' });
    const done = stopInstall(w.install, env, [], running.spawnFake);
    expect(done.stopped).toBe(false);
    expect(running.calls.filter((call) => call.args.includes('status'))).toHaveLength(2); // asked again once the folder's programs went
  });

  it('with no launcher in the folder only ends what runs there', () => {
    const w = world('stop-no-launcher');
    const { calls, spawnFake } = fake({ status: '{}', left: '0' });
    expect(stopInstall(w.install, env, [], spawnFake).stopped).toBe(true);
    expect(calls).toHaveLength(2); // the window's pass and the sweep: no launcher to ask
  });

  it.skipIf(process.platform !== 'win32')(
    'ends a program that runs from the install folder and no other, a folder with a longer name beside it included',
    async () => {
      const w = world('stop-real');
      const inside = join(w.install, 'resources', 'node', 'node.exe');
      const beside = join(`${w.install}-two`, 'node.exe');
      for (const exe of [inside, beside]) {
        mkdirSync(dirname(exe), { recursive: true });
        copyFileSync(process.execPath, exe);
      }
      const start = async (exe: string) => {
        const child = spawn(exe, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
        await once(child, 'spawn');
        return child;
      };
      const [theirs, neighbour] = [await start(inside), await start(beside)];
      try {
        const done = stopInstall(w.install, env, [process.pid, process.ppid]);
        expect(done).toEqual({ stopped: true, left: [] });
        await once(theirs, 'exit');
        expect(neighbour.exitCode).toBeNull(); // still running
      } finally {
        theirs.kill();
        neighbour.kill();
        if (neighbour.exitCode === null) await once(neighbour, 'exit');
      }
    },
  );
});
