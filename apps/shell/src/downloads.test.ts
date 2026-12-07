import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { BRIDGE_CHANNELS, SAVE_FAILED_CHANNEL, buildBridge } from './bridge.ts';
import { watchDownloads } from './downloads.ts';
import { startShell } from './shell.ts';
import { FAKE_BUILD_ID, fakeShell } from './testing/fakes.ts';
import { fakeSavedFiles } from './testing/fakes-folder.ts';
import { fakeLog } from './testing/fakes-log.ts';
import { fakeWindow } from './testing/fakes-window.ts';
import { settle } from './testing/fakes-tray.ts';

import type { WindowOptions } from './ports.ts';

const OPTIONS = {} as unknown as WindowOptions;
const DESKTOP = join('E:\\', 'scratch', 'desktop', 'frame.png');

/** A window that watches its downloads, a disk with the file `texts` and the log. */
const watched = () => {
  const window = fakeWindow(OPTIONS);
  const files = fakeSavedFiles();
  const log = fakeLog();
  watchDownloads(window, files, log);
  return { window, files, log };
};

describe('watchDownloads', () => {
  it('logs a finished save, removes nothing and tells the page nothing', async () => {
    const { window, files, log } = watched();
    window.startDownload({ name: 'frame.png', savePath: DESKTOP, bytes: 4096 }).end('completed');
    await settle();
    expect(log.lines).toMatchObject([{ level: 'info', msg: 'download-ended' }]);
    expect(files.log).toEqual([]);
    expect(window.sent).toEqual([]);
  });

  it('writes no file name into the log, whichever way a save ended', async () => {
    const { window, log } = watched();
    window.startDownload({ name: 'frame.png', savePath: DESKTOP, bytes: 4096 }).end('completed');
    window.startDownload({ name: 'frame.png', savePath: DESKTOP, bytes: 0 }).end('interrupted');
    await settle();
    expect(log.lines).toHaveLength(2);
    expect(JSON.stringify(log.lines)).not.toContain('frame.png');
  });

  it('removes the empty file an interrupted save left, logs it and tells the page', async () => {
    const { window, files, log } = watched();
    files.texts.set(DESKTOP, '');
    window.startDownload({ name: 'frame.png', savePath: DESKTOP, bytes: 0 }).end('interrupted');
    await settle();
    expect(files.texts.has(DESKTOP)).toBe(false);
    expect(log.lines).toMatchObject([
      { level: 'warn', msg: 'download-failed', fields: { state: 'interrupted', removed: true } },
    ]);
    expect(window.sent).toEqual([{ channel: SAVE_FAILED_CHANNEL, payload: null }]);
  });

  it('leaves a file that holds bytes where it is, but still tells the page', async () => {
    const { window, files } = watched();
    files.texts.set(DESKTOP, 'half a picture');
    window.startDownload({ name: 'frame.png', savePath: DESKTOP, bytes: 14 }).end('interrupted');
    await settle();
    expect(files.texts.get(DESKTOP)).toBe('half a picture');
    expect(window.sent).toHaveLength(1);
  });

  it('treats a cancel after a path was chosen as a failure', async () => {
    const { window, files } = watched();
    files.texts.set(DESKTOP, '');
    window.startDownload({ name: 'frame.png', savePath: DESKTOP, bytes: 0 }).end('cancelled');
    await settle();
    expect(files.texts.has(DESKTOP)).toBe(false);
    expect(window.sent).toHaveLength(1);
  });

  it('says nothing and touches no file when the user cancels the save dialog himself', async () => {
    const { window, files, log } = watched();
    window.startDownload({ name: 'frame.png', savePath: '', bytes: 0 }).end('cancelled');
    await settle();
    expect(files.log).toEqual([]);
    expect(window.sent).toEqual([]);
    expect(log.lines.map((line) => line.level)).toEqual(['info']);
  });

  it('still tells the page when the file cannot be removed, and logs why', async () => {
    const { window, files, log } = watched();
    files.removeFails = true;
    window.startDownload({ name: 'frame.png', savePath: DESKTOP, bytes: 0 }).end('interrupted');
    await settle();
    expect(log.messages()).toEqual(['download-cleanup-failed', 'download-failed']);
    expect(window.sent).toHaveLength(1);
  });
});

describe('the user’s studio window', () => {
  it('watches its downloads: a broken save is told to the page', async () => {
    const { ports, windows } = fakeShell();
    await startShell(ports, {
      dataDir: join('E:\\', 'scratch', 'data'),
      port: 9301,
      preloadPath: join('E:\\', 'app', 'shell', 'preload.cjs'),
      buildId: FAKE_BUILD_ID,
    });
    const window = windows.created[0];
    window?.startDownload({ name: 'frame.png', savePath: '', bytes: 0 }).end('interrupted');
    await settle();
    expect(window?.sent).toEqual([{ channel: SAVE_FAILED_CHANNEL, payload: null }]);
  });
});

describe('the preload’s save-failed listener', () => {
  it('hears the push with no payload and stops on request', () => {
    const listeners = new Set<(event: unknown, ...args: unknown[]) => void>();
    const bridge = buildBridge({
      invoke: () => Promise.resolve(null),
      on: (channel, listener) => {
        if (channel === SAVE_FAILED_CHANNEL) listeners.add(listener);
      },
      removeListener: (_channel, listener) => {
        listeners.delete(listener);
      },
    });
    let heard = 0;
    const stop = bridge.onSaveFailed(() => {
      heard += 1;
    });
    for (const listener of listeners) listener({ sender: 'ipc-event' }, { path: DESKTOP });
    expect(heard).toBe(1);
    stop();
    expect(listeners.size).toBe(0);
    expect(Object.values(BRIDGE_CHANNELS)).not.toContain(SAVE_FAILED_CHANNEL);
  });
});
