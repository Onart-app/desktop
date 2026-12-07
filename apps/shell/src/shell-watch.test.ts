import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { startShell } from './shell.ts';
import { FAKE_BUILD_ID, fakeShell, healthOf } from './testing/fakes.ts';
import { settle } from './testing/fakes-tray.ts';

const CONFIG = {
  dataDir: join('E:\\', 'scratch', 'data'),
  port: 9301,
  preloadPath: join('E:\\', 'app', 'shell', 'preload.cjs'),
  buildId: FAKE_BUILD_ID,
};
const ORIGIN = 'http://127.0.0.1:9301';

/** A started lead shell over fakes, with a way to let `polls` health polls (5 s each) pass. */
const started = async () => {
  const fakes = fakeShell();
  await startShell(fakes.ports, CONFIG);
  const window = fakes.windows.created[0];
  if (window === undefined) throw new Error('the studio window was not created');
  const pass = async (polls: number): Promise<void> => {
    for (let poll = 0; poll < polls; poll += 1) {
      fakes.clock.advance(5000);
      for (let turn = 0; turn < 6; turn += 1) await settle();
    }
  };
  return { ...fakes, window, pass, commands: () => fakes.launcher.runs.map((run) => run.command) };
};

describe('startShell and the backend watch', () => {
  it('starts a studio that died again and the window loads it', async () => {
    const w = await started();
    w.launcher.onRun = () => {
      w.health.answer = healthOf();
    };
    w.health.answer = undefined;
    await w.pass(2);
    expect(w.commands()).toEqual(['up']);
    // the start page while it waited, then the studio again
    expect(w.window.loaded.at(-1)).toBe(ORIGIN);
    expect(w.window.loaded.at(-2)).toMatch(/^data:text\/html/);
  });

  it('the Windows session ending pauses the watch: the server stopped with it is not started again', async () => {
    const w = await started();
    const loadedBefore = w.window.loaded.length;
    w.window.querySessionEnd();
    // `down` (the session's stop) ends and the server is gone, while its record may still be there
    w.health.answer = undefined;
    await w.pass(4);
    expect(w.commands()).toEqual(['down']);
    expect(w.window.loaded).toHaveLength(loadedBefore);
  });
});
