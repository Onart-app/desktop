import { describe, expect, it } from 'vitest';

import {
  AGENT_ACTIVITY_CHANNEL,
  BRIDGE_CHANNELS,
  buildBridge,
  BRIDGE_KEY,
  exposeBridge,
} from './bridge.ts';
import { registerBridgeHandlers } from './ipc.ts';
import { studioOrigin } from './guards.ts';
import { words } from './speech.ts';
import { fakeShell } from './testing/fakes.ts';
import { fakeIpc } from './testing/fakes-preload.ts';

import type { BridgeAnswer, OnartShell } from './bridge.ts';
import type { FakeShell } from './testing/fakes.ts';

const ORIGIN = studioOrigin(9240);

describe('the preload bridge', () => {
  it('sends frame ids and a purpose over their channels', async () => {
    const sent: unknown[][] = [];
    const bridge = buildBridge({
      invoke: (channel, ...args) => {
        sent.push([channel, ...args]);
        return Promise.resolve({ ok: true });
      },
    });
    await bridge.startDrag(['frm_a', 'frm_b']);
    await bridge.reveal('frm_a');
    await bridge.pickFolder('gallery');
    expect(sent).toEqual([
      [BRIDGE_CHANNELS.startDrag, ['frm_a', 'frm_b']],
      [BRIDGE_CHANNELS.reveal, 'frm_a'],
      [BRIDGE_CHANNELS.pickFolder, 'gallery'],
    ]);
  });

  it('reads the main process’s answers, and takes anything odd for a failure or a cancel', async () => {
    const answers: unknown[] = [
      { ok: true },
      { ok: false, reason: 'not-found' },
      { ok: false, reason: 'surprise' },
      'nonsense',
      null,
    ];
    const bridge = buildBridge({ invoke: () => Promise.resolve(answers.shift()) });
    expect(await bridge.reveal('frm_a')).toEqual({ ok: true });
    expect(await bridge.reveal('frm_a')).toEqual({ ok: false, reason: 'not-found' });
    expect(await bridge.reveal('frm_a')).toEqual({ ok: false, reason: 'failed' });
    expect(await bridge.startDrag(['frm_a'])).toEqual({ ok: false, reason: 'failed' });
    expect(await bridge.startDrag(['frm_a'])).toEqual({ ok: false, reason: 'failed' });

    const picks: unknown[] = ['E:\\Gallery', undefined, 42];
    const picker = buildBridge({ invoke: () => Promise.resolve(picks.shift()) });
    expect(await picker.pickFolder('models')).toBe('E:\\Gallery');
    expect(await picker.pickFolder('models')).toBeNull();
    expect(await picker.pickFolder('models')).toBeNull();
  });
});

describe('the agent strip’s side of the bridge', () => {
  it('says whether the agent API runs: only when the preload was told so', () => {
    expect(buildBridge(fakeIpc()).agent).toBe(false);
    expect(buildBridge(fakeIpc(), { agent: false }).agent).toBe(false);
    expect(buildBridge(fakeIpc(), { agent: true }).agent).toBe(true);
  });

  it('hands the listener a copy of each request, never the IPC event, until it stops listening', () => {
    const ipc = fakeIpc();
    const heard: unknown[] = [];
    const stop = buildBridge(ipc, { agent: true }).onAgentActivity((activity) => {
      heard.push(activity);
    });
    expect(AGENT_ACTIVITY_CHANNEL).not.toBe(BRIDGE_CHANNELS.reveal);
    expect(Object.values(BRIDGE_CHANNELS)).not.toContain(AGENT_ACTIVITY_CHANNEL);

    ipc.push(AGENT_ACTIVITY_CHANNEL, {
      name: 'coder-1',
      at: 5,
      ttlSec: 20,
      call: 'POST /eval',
      extra: 1,
    });
    expect(heard).toEqual([{ name: 'coder-1', at: 5, ttlSec: 20, call: 'POST /eval' }]);

    stop();
    expect(ipc.count(AGENT_ACTIVITY_CHANNEL)).toBe(0);
    ipc.push(AGENT_ACTIVITY_CHANNEL, { name: 'coder-1', at: 6, ttlSec: 20, call: 'GET /shot' });
    expect(heard).toHaveLength(1);
  });

  it('drops a payload that is not an activity, cuts long text and keeps the lit time sane', () => {
    const ipc = fakeIpc();
    const heard: { name: string; call: string; ttlSec: number }[] = [];
    buildBridge(ipc).onAgentActivity((activity) => {
      heard.push(activity);
    });
    for (const odd of [
      null,
      'GET /shot',
      {},
      { name: 'a', at: 1, ttlSec: 20 },
      { name: 7, at: 1, ttlSec: 20, call: 'x' },
      { name: 'a', at: 'now', ttlSec: 20, call: 'x' },
      { name: 'a', at: 1, ttlSec: Number.NaN, call: 'x' },
    ]) {
      ipc.push(AGENT_ACTIVITY_CHANNEL, odd);
    }
    expect(heard).toEqual([]);

    ipc.push(AGENT_ACTIVITY_CHANNEL, {
      name: 'n'.repeat(500),
      at: 1,
      ttlSec: 9999,
      call: 'c'.repeat(500),
    });
    ipc.push(AGENT_ACTIVITY_CHANNEL, { name: 'a', at: 1, ttlSec: 0, call: 'x' });
    expect(
      heard.map((activity) => [activity.name.length, activity.call.length, activity.ttlSec]),
    ).toEqual([
      [80, 80, 120],
      [1, 1, 1],
    ]);
  });

  it('listens to nothing, and stops cleanly, where the IPC has no listeners (a bare invoker)', () => {
    const stop = buildBridge({ invoke: () => Promise.resolve(null) }).onAgentActivity(
      () => undefined,
    );
    expect(stop).toBeTypeOf('function');
    // a stop that throws fails the test here
    stop();
  });
});

const FRAME_A = 'frm_0123456789';
const FRAME_B = 'frm_abcdefghjk';
const FILE_A = 'E:\\Gallery\\a.png';
const FILE_B = 'E:\\Gallery\\b.png';
const PAGE = `${ORIGIN}/app/`;

const setup = (): FakeShell => {
  const fake = fakeShell();
  fake.api.framePaths.set(FRAME_A, FILE_A);
  fake.api.framePaths.set(FRAME_B, FILE_B);
  registerBridgeHandlers(fake.ports, () => ORIGIN);
  return fake;
};

describe('registerBridgeHandlers', () => {
  it('registers the bridge channels and no others', () => {
    // The window calls belong to the window, so `registerWindowHandlers` registers them (window-controls.test.ts).
    const { windowAction, getWindowState, ...bridge } = BRIDGE_CHANNELS;
    expect([windowAction, getWindowState]).toHaveLength(2);
    expect(setup().ipc.channels()).toEqual(Object.values(bridge).sort());
  });

  it('refuses a sender outside the studio origin, or one that is gone, and does nothing', async () => {
    const { ipc, api, app, dialogs } = setup();
    dialogs.folders = ['E:\\x'];
    const forbidden: BridgeAnswer = { ok: false, reason: 'forbidden' };
    for (const sender of ['https://evil.example/', 'file:///C:/x.html', 'about:blank', undefined]) {
      expect(await ipc.invoke(BRIDGE_CHANNELS.reveal, sender, FRAME_A)).toEqual(forbidden);
      expect(await ipc.invoke(BRIDGE_CHANNELS.startDrag, sender, [FRAME_A])).toEqual(forbidden);
      expect(await ipc.invoke(BRIDGE_CHANNELS.pickFolder, sender, 'gallery')).toBeNull();
    }
    expect(api.pathCalls).toEqual([]);
    expect(app.revealed).toEqual([]);
    expect(ipc.drags).toEqual([]);
    expect(dialogs.picked).toEqual([]);
  });

  describe('startDrag', () => {
    it('drags the files the studio API gives for the frames, in order, each once', async () => {
      const { ipc, api } = setup();
      const answer = await ipc.invoke(BRIDGE_CHANNELS.startDrag, PAGE, [FRAME_B, FRAME_A, FRAME_B]);
      expect(answer).toEqual({ ok: true });
      expect(ipc.drags).toEqual([[FILE_B, FILE_A]]);
      expect(api.pathCalls).toEqual([FRAME_B, FRAME_A]);
    });

    it('keeps the order and asks for a big selection a few frames at a time', async () => {
      const { ipc, api } = setup();
      let live = 0;
      let peak = 0;
      const ids = Array.from({ length: 40 }, (_, i) => `frm_${String(i).padStart(10, '0')}`);
      api.dragPath = async (id) => {
        live += 1;
        peak = Math.max(peak, live);
        await Promise.resolve();
        live -= 1;
        return `E:\\Gallery\\${id}.png`;
      };
      expect(await ipc.invoke(BRIDGE_CHANNELS.startDrag, PAGE, ids)).toEqual({ ok: true });
      expect(ipc.drags[0]).toEqual(ids.map((id) => `E:\\Gallery\\${id}.png`));
      expect(peak).toBeLessThanOrEqual(8);
    });

    it('leaves out a frame the studio does not know, and answers not-found when none is known', async () => {
      const { ipc } = setup();
      expect(
        await ipc.invoke(BRIDGE_CHANNELS.startDrag, PAGE, [FRAME_A, 'frm_zzzzzzzzzz']),
      ).toEqual({ ok: true });
      expect(ipc.drags).toEqual([[FILE_A]]);
      expect(await ipc.invoke(BRIDGE_CHANNELS.startDrag, PAGE, ['frm_zzzzzzzzzz'])).toEqual({
        ok: false,
        reason: 'not-found',
      });
      expect(ipc.drags).toHaveLength(1);
    });

    it('never takes a path from the page: anything that is not a frame id is invalid', async () => {
      const { ipc, api } = setup();
      const invalid: BridgeAnswer = { ok: false, reason: 'invalid' };
      for (const bad of [
        ['C:\\Windows\\win.ini'],
        [FILE_A],
        ['../../etc/passwd'],
        [FRAME_A, 'E:\\secret.png'],
        [],
        FRAME_A,
        FILE_A,
        { ids: [FRAME_A] },
        [42],
        undefined,
        Array.from({ length: 501 }, () => FRAME_A),
      ]) {
        expect(await ipc.invoke(BRIDGE_CHANNELS.startDrag, PAGE, bad)).toEqual(invalid);
      }
      expect(api.pathCalls).toEqual([]);
      expect(ipc.drags).toEqual([]);
    });

    it('answers failed when the studio does not answer or the drag cannot start', async () => {
      const fake = setup();
      fake.api.pathFails = true;
      const failed: BridgeAnswer = { ok: false, reason: 'failed' };
      expect(await fake.ipc.invoke(BRIDGE_CHANNELS.startDrag, PAGE, [FRAME_A])).toEqual(failed);
      fake.api.pathFails = false;
      fake.ipc.dragFails = true;
      expect(await fake.ipc.invoke(BRIDGE_CHANNELS.startDrag, PAGE, [FRAME_A])).toEqual(failed);
    });
  });

  describe('reveal', () => {
    it('shows the file the studio API gives for the frame', async () => {
      const { ipc, app } = setup();
      expect(await ipc.invoke(BRIDGE_CHANNELS.reveal, PAGE, FRAME_B)).toEqual({ ok: true });
      expect(app.revealed).toEqual([FILE_B]);
    });

    it('refuses a path, an unknown frame and a studio that does not answer', async () => {
      const fake = setup();
      const { ipc, app } = fake;
      expect(await ipc.invoke(BRIDGE_CHANNELS.reveal, PAGE, FILE_A)).toEqual({
        ok: false,
        reason: 'invalid',
      });
      expect(await ipc.invoke(BRIDGE_CHANNELS.reveal, PAGE, [FRAME_A])).toEqual({
        ok: false,
        reason: 'invalid',
      });
      expect(await ipc.invoke(BRIDGE_CHANNELS.reveal, PAGE, 'frm_zzzzzzzzzz')).toEqual({
        ok: false,
        reason: 'not-found',
      });
      fake.api.pathFails = true;
      expect(await ipc.invoke(BRIDGE_CHANNELS.reveal, PAGE, FRAME_A)).toEqual({
        ok: false,
        reason: 'failed',
      });
      expect(app.revealed).toEqual([]);
    });
  });

  describe('pickFolder', () => {
    it('opens the folder dialog titled for the purpose and answers the chosen folder', async () => {
      const { ipc, dialogs } = setup();
      dialogs.folders = ['E:\\Gallery2'];
      expect(await ipc.invoke(BRIDGE_CHANNELS.pickFolder, PAGE, 'gallery')).toBe('E:\\Gallery2');
      await ipc.invoke(BRIDGE_CHANNELS.pickFolder, PAGE, 'models');
      await ipc.invoke(BRIDGE_CHANNELS.pickFolder, PAGE, 'engine');
      await ipc.invoke(BRIDGE_CHANNELS.pickFolder, PAGE, 'data');
      const titles = words().dataFolderBox.folderTitles;
      expect(dialogs.picked.map((asked) => asked.title)).toEqual([
        titles.gallery,
        titles.models,
        titles.engine,
        titles.data,
      ]);
    });

    it('titles the project and place purposes and opens the dialog in a start folder that is a drive path', async () => {
      const { ipc, dialogs } = setup();
      dialogs.folders = ['E:\\Fern\\x'];
      expect(await ipc.invoke(BRIDGE_CHANNELS.pickFolder, PAGE, 'project', 'E:\\Fern')).toBe(
        'E:\\Fern\\x',
      );
      await ipc.invoke(BRIDGE_CHANNELS.pickFolder, PAGE, 'place');
      await ipc.invoke(BRIDGE_CHANNELS.pickFolder, PAGE, 'project', '..\\..\\x');
      await ipc.invoke(BRIDGE_CHANNELS.pickFolder, PAGE, 'project', 42);
      const titles = words().dataFolderBox.folderTitles;
      expect(dialogs.picked).toEqual([
        { title: titles.project, defaultPath: 'E:\\Fern' },
        { title: titles.place },
        { title: titles.project },
        { title: titles.project },
      ]);
    });

    it('sends the start folder over the channel only when the page gave one', async () => {
      const sent: unknown[][] = [];
      const bridge = buildBridge({
        invoke: (channel, ...args) => {
          sent.push([channel, ...args]);
          return Promise.resolve(null);
        },
      });
      await bridge.pickFolder('project', 'E:\\Fern');
      expect(sent).toEqual([[BRIDGE_CHANNELS.pickFolder, 'project', 'E:\\Fern']]);
    });

    it('answers null when the user cancels, the purpose is unknown or the dialog fails', async () => {
      const { ipc, dialogs } = setup();
      expect(await ipc.invoke(BRIDGE_CHANNELS.pickFolder, PAGE, 'gallery')).toBeNull();
      dialogs.folders = ['E:\\x'];
      expect(await ipc.invoke(BRIDGE_CHANNELS.pickFolder, PAGE, 'C:\\Windows')).toBeNull();
      expect(await ipc.invoke(BRIDGE_CHANNELS.pickFolder, PAGE, undefined)).toBeNull();
      expect(dialogs.picked).toHaveLength(1);
      dialogs.pickFails = true;
      expect(await ipc.invoke(BRIDGE_CHANNELS.pickFolder, PAGE, 'models')).toBeNull();
    });
  });
});

describe('the page side of the capture guard', () => {
  it('sends the state synchronously and reports the window protected only when the shell says so', () => {
    const sent: unknown[][] = [];
    const bridge = buildBridge({
      invoke: () => Promise.resolve(null),
      sendSync: (channel, ...args) => {
        sent.push([channel, ...args]);
        return true;
      },
    });
    expect(bridge.setCaptureGuard(true)).toBe(true);
    expect(sent.filter(([channel]) => channel === BRIDGE_CHANNELS.captureGuard)).toEqual([
      [BRIDGE_CHANNELS.captureGuard, true],
    ]);

    const odd = [undefined, 'yes', 1];
    const doubtful = buildBridge({
      invoke: () => Promise.resolve(null),
      sendSync: () => odd.shift(),
    });
    expect([
      doubtful.setCaptureGuard(true),
      doubtful.setCaptureGuard(true),
      doubtful.setCaptureGuard(true),
    ]).toEqual([false, false, false]);
    const mute = buildBridge({ invoke: () => Promise.resolve(null) });
    expect(mute.setCaptureGuard(true)).toBe(false);
    const broken = buildBridge({
      invoke: () => Promise.resolve(null),
      sendSync: () => {
        throw new Error('gone');
      },
    });
    expect(broken.setCaptureGuard(true)).toBe(false);
  });

  it('a page that is not a web page (the shell’s own data: page) makes no synchronous call', () => {
    const sent: string[] = [];
    const invoker = {
      invoke: () => Promise.resolve(null),
      sendSync: (channel: string) => {
        sent.push(channel);
        return true;
      },
    };
    const bridge = buildBridge(invoker, { web: false });
    expect(bridge.look).toBeUndefined();
    expect(bridge.setCaptureGuard(true)).toBe(false);
    expect(sent).toEqual([]);
    buildBridge(invoker);
    expect(sent).toEqual([BRIDGE_CHANNELS.lookSync]);
  });
});

describe('exposeBridge', () => {
  it('exposes window.onartShell with exactly its calls, the agent flag and the listeners, and nothing else', () => {
    const exposed: [string, OnartShell][] = [];
    exposeBridge(
      {
        exposeInMainWorld: (key, api) => {
          exposed.push([key, api]);
        },
      },
      { invoke: () => Promise.resolve({ ok: true }) },
    );
    expect(exposed).toHaveLength(1);
    expect(exposed[0]?.[0]).toBe('onartShell');
    expect(BRIDGE_KEY).toBe('onartShell');
    expect(Object.keys(exposed[0]?.[1] ?? {}).sort()).toEqual([
      'agent',
      'answerQuestion',
      'getAutostart',
      'getDataFolder',
      'getWindowState',
      'getZoom',
      'look',
      'onAgentActivity',
      'onLook',
      'onQuestion',
      'onSaveFailed',
      'onWindowState',
      'onZoom',
      'pickFile',
      'pickFolder',
      'reveal',
      'setAutostart',
      'setCaptureGuard',
      'setDataFolder',
      'setLook',
      'startDrag',
      'windowAction',
      'zoomAction',
    ]);
  });
});
