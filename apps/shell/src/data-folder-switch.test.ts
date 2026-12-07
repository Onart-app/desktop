import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { pointerFile, pointerText } from './data-folder.ts';
import { createDataFolderBridge } from './data-folder-switch.ts';
import { createSaveTally } from './downloads.ts';
import { FAKE_BUILD_ID, fakeShell } from './testing/fakes.ts';
import { settle, statusOf } from './testing/fakes-tray.ts';

import type { Quit } from './quit.ts';
import type { DataFolderVerdict } from '@onart/contracts';

const INSTALL = join('E:\\', 'Onart');
const POINTER = pointerFile(INSTALL);
const CURRENT = join(INSTALL, 'data');
const TARGET = join('F:\\', 'Art', 'Onart-data');
const PORT = 9240;

const quitOf = (leaving = false): Quit & { tracked: Promise<unknown>[] } => {
  const tracked: Promise<unknown>[] = [];
  return {
    tracked,
    request: () => Promise.resolve(),
    handOver: () => Promise.resolve(),
    sessionEnding: () => undefined,
    track: (action) => {
      tracked.push(action);
    },
    isQuitting: () => leaving,
  };
};

/** A watch that records the calls it gets. */
const recordingWatch = (order: string[]) => ({
  watch: {
    pause: () => order.push('pause'),
    resume: (port: number) => order.push(`resume:${String(port)}`),
    dispose: () => order.push('dispose'),
  },
});

const setup = (options: { pointer?: string | undefined; leaving?: boolean } = {}) => {
  const fake = fakeShell();
  const order: string[] = [];
  const pointer = 'pointer' in options ? options.pointer : POINTER;
  const quit = quitOf(options.leaving);
  // the lifecycle config of the run: the switch moves its `dataDir`
  const config = { dataDir: CURRENT, port: PORT, buildId: FAKE_BUILD_ID };
  const { watch } = recordingWatch(order);
  const bridge = createDataFolderBridge({ ports: fake.ports, config, pointer, quit, watch });
  // One shared log of the calls that matter, in the order they happen.
  const { api, files, shellRecord } = fake;
  const check = api.dataFolderCheck.bind(api);
  api.dataFolderCheck = (path) => {
    order.push('check');
    return check(path);
  };
  const status = api.status.bind(api);
  api.status = () => {
    order.push('status');
    return status();
  };
  const switchTo = api.switchDataFolder.bind(api);
  api.switchDataFolder = (path) => {
    order.push('switch');
    return switchTo(path);
  };
  const write = files.writeAtomic.bind(files);
  files.writeAtomic = (file, text) => {
    order.push('write');
    return write(file, text);
  };
  const clear = shellRecord.clear.bind(shellRecord);
  shellRecord.clear = () => {
    order.push(`clear:${config.dataDir}`);
    return clear();
  };
  const record = shellRecord.write.bind(shellRecord);
  shellRecord.write = () => {
    order.push(`record:${config.dataDir}`);
    return record();
  };
  return { ...fake, bridge, order, quit, config };
};

describe('getDataFolder', () => {
  it('names the folder in force and its root, and says it can be changed when a pointer decides', () => {
    const root = join('F:\\', 'Studio');
    const { bridge, config } = setup();
    config.dataDir = join(root, 'data');
    expect(bridge.info).toEqual({ path: config.dataDir, changeable: true, root });
  });

  it('names no root while the install folder’s own data is in force, a pointer naming it or not', () => {
    // the pointer names `<install>\data` (hand-written, or by a switch): the install folder is no root to show
    expect(setup().bridge.info).toEqual({ path: CURRENT, changeable: true, root: null });
    expect(setup({ pointer: undefined }).bridge.info.root).toBeNull();
  });

  it('says it cannot be changed in a dev run or a run given --data-dir', () => {
    expect(setup({ pointer: undefined }).bridge.info).toEqual({
      path: CURRENT,
      changeable: false,
      root: null,
    });
  });
});

describe('setDataFolder: the order', () => {
  it('judges, checks for work, has the server serve the folder, writes the pointer, moves the records, and neither stops the studio nor restarts the app', async () => {
    const { bridge, order, files, launcher, app, tray, api, config } = setup();
    expect(await bridge.set(TARGET)).toEqual({ ok: true });
    expect(order).toEqual([
      'check',
      'status',
      'pause',
      'switch',
      'write',
      `clear:${CURRENT}`,
      `record:${TARGET}`,
      `resume:${String(PORT)}`,
    ]);
    expect(api.switched).toEqual([TARGET]);
    expect(files.texts.get(POINTER)).toBe(pointerText(TARGET));
    // the window and the server stay: nothing was stopped or relaunched
    expect(launcher.runs).toEqual([]);
    expect(app.relaunches).toBe(0);
    expect(app.exits).toEqual([]);
    expect(tray.disposed).toBe(false);
    // every later start, stop and log of the shell reads the new folder
    expect(config.dataDir).toBe(TARGET);
  });

  it('shows the new folder in getDataFolder after the switch', async () => {
    const { bridge } = setup();
    await bridge.set(TARGET);
    expect(bridge.info).toEqual({ path: TARGET, changeable: true, root: null });
  });

  it('writes the folder the server resolved, not the text the page sent', async () => {
    const { bridge, api, files } = setup();
    api.verdicts.set('f:/art/onart-data/', { ok: true, path: TARGET, kind: 'empty' });
    await bridge.set('  f:/art/onart-data/ ');
    expect(api.checked).toEqual(['f:/art/onart-data/']);
    expect(api.switched).toEqual([TARGET]);
    expect(files.texts.get(POINTER)).toBe(pointerText(TARGET));
  });

  it('writes { root } for a root’s data folder and { dataDir } for a folder named otherwise', async () => {
    const root = join('F:\\', 'Studio');
    const data = join(root, 'data');
    const { bridge, api, files } = setup();
    api.verdicts.set(data, { ok: true, path: data, kind: 'empty' });
    await bridge.set(data);
    expect(JSON.parse(files.texts.get(POINTER) ?? '')).toEqual({ root });
    expect(files.folders.has(data)).toBe(true);

    const other = setup();
    await other.bridge.set(TARGET);
    expect(JSON.parse(other.files.texts.get(POINTER) ?? '')).toEqual({ dataDir: TARGET });
  });

  it('hands itself to the quit machine, so a quit waits for it', async () => {
    const { bridge, quit } = setup();
    await bridge.set(TARGET);
    expect(quit.tracked).toHaveLength(1);
  });
});

describe('setDataFolder: when nothing may change', () => {
  const untouched = (fake: ReturnType<typeof setup>): void => {
    expect(fake.files.log).toEqual([]);
    expect(fake.api.switched).toEqual([]);
    expect(fake.config.dataDir).toBe(CURRENT);
    expect(fake.shellRecord.calls).toEqual([]);
    expect(fake.app.relaunches).toBe(0);
    expect(fake.app.exits).toEqual([]);
  };

  it('writes nothing when the server refuses, and passes its typed reason on', async () => {
    const fake = setup();
    const refusal: DataFolderVerdict = {
      ok: false,
      kind: 'refused',
      path: TARGET,
      reason: 'foreign',
      message: 'not empty',
    };
    fake.api.verdicts.set(TARGET, refusal);
    expect(await fake.bridge.set(TARGET)).toEqual({ ok: false, reason: 'refused', why: 'foreign' });
    untouched(fake);
  });

  it('does not ask the server while a job runs or waits, or the helper’s LLM call holds the lane', async () => {
    for (const queue of [
      { running: 'job_0123456789' as const },
      { queued: 2 },
      { waitingGpu: 1 },
      {
        llm: [
          {
            id: 'llm_0123456789' as const,
            kind: 'describe' as const,
            state: 'waiting' as const,
            label: '',
            author: 'agent' as const,
            createdAt: '2026-10-20T10:00:00.000Z',
          },
        ],
      },
    ]) {
      const fake = setup();
      fake.api.statusAnswer = statusOf(queue);
      expect(await fake.bridge.set(TARGET)).toEqual({ ok: false, reason: 'busy' });
      expect(fake.order).toEqual(['check', 'status']);
      untouched(fake);
    }
  });

  it('does not ask the server while models download or the window saves a file', async () => {
    const downloading = setup();
    downloading.api.downloadsAnswer = 1;
    expect(await downloading.bridge.set(TARGET)).toEqual({ ok: false, reason: 'busy' });
    untouched(downloading);

    const saves = createSaveTally();
    const fake = fakeShell();
    const config = { dataDir: CURRENT, port: PORT, buildId: FAKE_BUILD_ID };
    const bridge = createDataFolderBridge({
      ports: fake.ports,
      config,
      pointer: POINTER,
      quit: quitOf(),
      saves,
    });
    saves.active = 1;
    expect(await bridge.set(TARGET)).toEqual({ ok: false, reason: 'busy' });
    expect(fake.api.switched).toEqual([]);
    expect(fake.files.log).toEqual([]);
    saves.active = 0;
    expect(await bridge.set(TARGET)).toEqual({ ok: true });
  });

  it('answers failed when the server does not answer the judge', async () => {
    const fake = setup();
    fake.api.checkFails = true;
    expect(await fake.bridge.set(TARGET)).toEqual({ ok: false, reason: 'failed' });
    untouched(fake);
  });

  it('refuses a pointer the shell’s own rules refuse, even from a server that said yes', async () => {
    const fake = setup();
    fake.api.verdicts.set('\\\\server\\Data', {
      ok: true,
      path: '\\\\server\\Data',
      kind: 'empty',
    });
    expect(await fake.bridge.set('\\\\server\\Data')).toEqual({
      ok: false,
      reason: 'refused',
      why: 'not-local',
    });
    untouched(fake);
  });

  it('is unavailable without a pointer, invalid for anything but a path, and failed once the app is leaving', async () => {
    const dev = setup({ pointer: undefined });
    expect(await dev.bridge.set(TARGET)).toEqual({ ok: false, reason: 'unavailable' });
    expect(dev.api.checked).toEqual([]);

    const fake = setup();
    for (const bad of [undefined, 42, '', '   ', { path: TARGET }, ['E:\\x'], 'x'.repeat(1025)]) {
      expect(await fake.bridge.set(bad)).toEqual({ ok: false, reason: 'invalid' });
    }
    expect(fake.api.checked).toEqual([]);

    const leaving = setup({ leaving: true });
    expect(await leaving.bridge.set(TARGET)).toEqual({ ok: false, reason: 'failed' });
    expect(leaving.api.checked).toEqual([]);
  });

  it('runs one switch at a time', async () => {
    const fake = setup();
    let release: (() => void) | undefined;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const switchTo = fake.api.switchDataFolder.bind(fake.api);
    fake.api.switchDataFolder = async (path) => {
      await hold;
      return switchTo(path);
    };
    const first = fake.bridge.set(TARGET);
    await settle();
    expect(await fake.bridge.set(TARGET)).toEqual({ ok: false, reason: 'failed' });
    release?.();
    expect(await first).toEqual({ ok: true });
    expect(fake.api.switched).toEqual([TARGET]);
  });
});

describe('setDataFolder: when the server cannot take the folder', () => {
  it('changes nothing and resumes the watch when the server is busy, refuses it or does not open it', async () => {
    const answers = [
      { answer: { ok: false, reason: 'busy' } as const, said: { ok: false, reason: 'busy' } },
      {
        answer: { ok: false, reason: 'invalid', why: 'in-use' } as const,
        said: { ok: false, reason: 'refused', why: 'in-use' },
      },
      { answer: { ok: false, reason: 'failed' } as const, said: { ok: false, reason: 'failed' } },
    ];
    for (const { answer, said } of answers) {
      const fake = setup();
      fake.api.switchAnswer = answer;
      expect(await fake.bridge.set(TARGET)).toEqual(said);
      expect(fake.order).toEqual(['check', 'status', 'pause', 'switch', `resume:${String(PORT)}`]);
      expect(fake.files.texts.size).toBe(0);
      expect(fake.config.dataDir).toBe(CURRENT);
      expect(fake.shellRecord.calls).toEqual([]);
    }
  });

  it('settles a switch whose answer never came by the folder the server serves, and writes the pointer to match', async () => {
    const same = (path: string): DataFolderVerdict => ({
      ok: false,
      kind: 'refused',
      path,
      reason: 'same',
      message: 'in use',
    });
    // the server did switch, but the answer was lost; it answers «switching» twice before it says what it serves
    const switchedAnyway = setup();
    switchedAnyway.api.switchAnswer = { ok: false, reason: 'unanswered' };
    const { api } = switchedAnyway;
    const check = api.dataFolderCheck.bind(api);
    const switchTo = api.switchDataFolder.bind(api);
    let moving = 2;
    api.dataFolderCheck = (path) => {
      if (api.switched.length > 0 && moving > 0) {
        moving -= 1;
        return Promise.reject(new Error('503 switching'));
      }
      return check(path);
    };
    api.switchDataFolder = (path) => {
      api.verdicts.set(path, same(path));
      return switchTo(path);
    };
    expect(await switchedAnyway.bridge.set(TARGET)).toEqual({ ok: true });
    expect(switchedAnyway.files.texts.get(POINTER)).toBe(pointerText(TARGET));
    expect(switchedAnyway.config.dataDir).toBe(TARGET);
    expect(switchedAnyway.order).toContain(`record:${TARGET}`);

    // the server never took the folder: the old pointer and records stay
    const stayed = setup();
    stayed.api.switchAnswer = { ok: false, reason: 'unanswered' };
    stayed.api.verdicts.set(CURRENT, same(CURRENT));
    expect(await stayed.bridge.set(TARGET)).toEqual({ ok: false, reason: 'failed' });
    expect(stayed.files.texts.size).toBe(0);
    expect(stayed.config.dataDir).toBe(CURRENT);
    expect(stayed.shellRecord.calls).toEqual([]);
  });

  it('moves its records to the folder the server stays on when the pointer cannot be written and the way back fails', async () => {
    const fake = setup();
    fake.files.writeFails = true;
    const switchTo = fake.api.switchDataFolder.bind(fake.api);
    fake.api.switchDataFolder = (path) =>
      path === CURRENT ? Promise.resolve({ ok: false, reason: 'failed' }) : switchTo(path);
    expect(await fake.bridge.set(TARGET)).toEqual({ ok: false, reason: 'failed' });
    expect(fake.files.texts.size).toBe(0);
    expect(fake.config.dataDir).toBe(TARGET);
  });

  it('never writes a pointer for a folder the server did not open, and asks the server back when the pointer cannot be written', async () => {
    for (const failure of ['writeFails', 'makeFails'] as const) {
      const fake = setup();
      fake.files[failure] = true;
      expect(await fake.bridge.set(TARGET)).toEqual({ ok: false, reason: 'failed' });
      expect(fake.api.switched).toEqual([TARGET, CURRENT]);
      expect(fake.files.texts.size).toBe(0);
      expect(fake.config.dataDir).toBe(CURRENT);
      expect(fake.order.at(-1)).toBe(`resume:${String(PORT)}`);
    }
  });
});
