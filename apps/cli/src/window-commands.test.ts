import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { FRAME, PROJECT, WORKSPACE } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

/** A studio whose window answers `answer`. */
const studio = (answer: unknown) =>
  fakeStudio(
    studioRoutes({
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/ui/command': () => answer,
    }),
  );

describe('onart window', () => {
  it('reads the window state; with no window it says open false and is no error', async () => {
    const open = await gen(['window'], {
      ONART_URL: await studio({ done: true, result: { open: true, view: 'project' } }),
    });
    expect(open.json).toEqual({ done: true, open: true, view: 'project' });
    expect(inputsOf('/rpc/ui/command')).toEqual([{ command: { kind: 'state' } }]);
    await stopFakeStudio();
    const closed = await gen(['window'], {
      ONART_URL: await studio({ done: false, reason: 'no-window' }),
    });
    expect(closed.exitCode).toBe(0);
    expect(closed.json).toEqual({ open: false });
    const gone = await studio({ done: true });
    await stopFakeStudio();
    expect(await gen(['window'], { ONART_URL: gone })).toMatchObject({
      exitCode: 0,
      json: { open: false },
    });
    expect(await gen(['window', 'undo'], { ONART_URL: gone })).toMatchObject({
      exitCode: 4,
      json: { error: { code: 'STUDIO_UNREACHABLE', next: 'onart up' } },
    });
  });

  it('shows what the flags name, the workspace and the project by name, and sends the ids', async () => {
    const url = await studio({ done: true });
    await gen(
      [
        'window',
        'show',
        '--workspace',
        WORKSPACE.name,
        '--project',
        PROJECT.slug,
        '--select',
        `${FRAME.id},frm_0000000002`,
      ],
      { ONART_URL: url },
    );
    expect(inputsOf('/rpc/ui/command')).toEqual([
      {
        command: {
          kind: 'show',
          show: {
            workspace: WORKSPACE.id,
            project: PROJECT.id,
            select: [FRAME.id, 'frm_0000000002'],
          },
        },
      },
    ]);
  });

  it('fills the panel with the fields of the flags and refuses a bad one before any call', async () => {
    const url = await studio({ done: true, result: { panel: {} } });
    await gen(
      [
        'window',
        'fill',
        '--prompt',
        'a coin',
        '--count',
        '3',
        '--lora',
        'a.safetensors:0.5',
        '--param',
        'shift=3',
      ],
      { ONART_URL: url },
    );
    expect(inputsOf('/rpc/ui/command')).toEqual([
      {
        command: {
          kind: 'fill',
          fill: {
            prompt: 'a coin',
            count: 3,
            loras: [{ name: 'a.safetensors', strength: 0.5 }],
            params: { shift: 3 },
          },
        },
      },
    ]);
    const bad = await gen(['window', 'fill', '--seed', 'abc'], { ONART_URL: url });
    expect(bad.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    expect(inputsOf('/rpc/ui/command')).toHaveLength(1);
  });

  it("reports a busy window as its reason alone, and a refusal with the window's why", async () => {
    const busy = await gen(['window', 'undo'], {
      ONART_URL: await studio({ done: false, reason: 'busy' }),
    });
    expect(busy.exitCode).toBe(1);
    expect(busy.json).toMatchObject({ error: { code: 'CONFLICT', details: { reason: 'busy' } } });
    await stopFakeStudio();
    const refused = await gen(['window', 'fill', '--aspect', '7:3'], {
      ONART_URL: await studio({
        done: false,
        reason: 'refused',
        result: { why: 'aspect 7:3 is not offered' },
      }),
    });
    expect(refused.json).toMatchObject({
      error: { code: 'INVALID_INPUT', message: expect.stringContaining('aspect 7:3') as string },
    });
  });
});

describe('onart window open and restart front', () => {
  const ran = (calls: (readonly string[])[]) => ({
    calls,
    run: (args: readonly string[]) => {
      calls.push(args);
      return Promise.resolve({ exitCode: 0, stdout: '{"started":true}\n', stderr: '' });
    },
  });
  const noWindow = { done: false, reason: 'no-window' };

  it('starts the app as the shortcut does for the user’s own studio, and the browser for any other', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'cli-window-'));
    try {
      const port = new URL(await studio(noWindow)).port;
      mkdirSync(join(dataDir, 'run'));
      writeFileSync(
        join(dataDir, 'run', 'studio.pid'),
        JSON.stringify({
          pid: 1,
          startedAt: '2026-01-01T00:00:00.000Z',
          exePath: 'node.exe',
          port: Number(port),
        }),
      );
      const shell: (readonly string[])[] = [];
      const launcher: (readonly string[])[] = [];
      const own = await gen(['window', 'open'], {}, ran(launcher).run, {
        dataDir,
        shell: ran(shell).run,
      });
      expect(own.json).toMatchObject({ done: true, opened: 'app' });
      expect(shell).toEqual([['--data-dir', dataDir, '--agent-port', '9260']]);
      expect(launcher).toEqual([]);

      // from a worktree the app would take the user's window slot: only the browser opens
      const fromTree = await gen(['window', 'open'], {}, ran(launcher).run, {
        dataDir,
        shell: ran(shell).run,
        worktree: true,
      });
      expect(fromTree.json).toMatchObject({ done: true, opened: 'browser' });
      expect(shell).toHaveLength(1);
      expect(launcher).toEqual([['up', '--open', '--data-dir', dataDir]]);
      launcher.length = 0;

      const failing = { exitCode: 1, stdout: '', stderr: 'electron missing' };
      const browser = await gen(['window', 'open'], {}, ran(launcher).run, {
        dataDir,
        shell: () => Promise.resolve(failing),
      });
      expect(browser.json).toMatchObject({ done: true, opened: 'browser' });
      expect(launcher).toEqual([['up', '--open', '--data-dir', dataDir]]);

      const sandbox = await gen(
        ['window', 'open'],
        { ONART_URL: await studio(noWindow) },
        ran(launcher).run,
        {
          shell: ran(shell).run,
        },
      );
      expect(sandbox.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
      expect(shell).toHaveLength(1);
      expect(launcher).toHaveLength(1);
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('reloads the page of the window for restart front, and takes no other part by mistake', async () => {
    await gen(['restart', 'front'], { ONART_URL: await studio({ done: true }) });
    expect(inputsOf('/rpc/ui/command')).toEqual([{ command: { kind: 'reload' } }]);
    const wrong = await gen(['restart', 'page']);
    expect(wrong.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
  });

  it('sends the look to the window for window look, and refuses a pick it does not have', async () => {
    const ONART_URL = await studio({ done: true, result: { look: { language: 'en' } } });
    await gen(['window', 'look', '--language', 'en', '--theme', 'light'], { ONART_URL });
    await gen(['window', 'look'], { ONART_URL });
    expect(inputsOf('/rpc/ui/command')).toEqual([
      { command: { kind: 'look', look: { language: 'en', theme: 'light' } } },
      { command: { kind: 'look', look: {} } },
    ]);
    const wrong = await gen(['window', 'look', '--theme', 'blue'], { ONART_URL });
    expect(wrong.json).toMatchObject({ error: { code: 'INVALID_INPUT' } });
    expect(inputsOf('/rpc/ui/command')).toHaveLength(2);
  });
});
