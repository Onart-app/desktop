import { INSTALL_STEP_IDS } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { formatGb } from '../../shared/lib/index.ts';
import {
  engineLive,
  environmentView,
  needsAttention,
  queueBusy,
  reportOf,
  runFor,
  statusNote,
  uvFact,
  stepLabel,
  STEP_LABELS,
} from './environment-view.ts';

import type { ViewContext } from './environment-view.ts';
import type { HardwareBanner } from './hardware.ts';
import type { EnvironmentStatus } from '@onart/contracts';

const env = () => w().web.entities.environment;
const GIB = 1024 ** 3;
const STEPS = String(INSTALL_STEP_IDS.length);
const LOCK = 'a'.repeat(64);
const desktop: ViewContext = { phone: false, busy: false, hardware: null };
const installing = (over: Partial<Extract<EnvironmentStatus, { state: 'installing' }>> = {}) =>
  ({
    state: 'installing',
    step: 'python',
    index: 4,
    total: INSTALL_STEP_IDS.length,
    label: 'python',
    ...over,
  }) as const;

describe('uvFact', () => {
  it('says nothing without a summary or for a word it does not know', () => {
    expect(uvFact(undefined)).toBeNull();
    expect(uvFact({ phase: 'Frobnicated', count: 1 })).toBeNull();
  });
});

describe('environmentView', () => {
  it('not installed: the row’s own download, its size as the label, and nothing else to say', () => {
    const view = environmentView(
      { state: 'not-installed' },
      { ...desktop, download: { comfy: Math.round(2.6 * GIB) } },
    );
    expect(view).toMatchObject({
      hero: true,
      title: w().web.shared.lib.engineWords.engineMissing,
      meta: null,
      run: null,
      action: {
        kind: 'install',
        label: formatGb(Math.round(2.6 * GIB)),
        icon: 'download',
        title: w().common.engineDownload,
        primary: false,
      },
      enabled: true,
      stop: false,
      copy: false,
    });
  });

  it('not installed with no size reported: the download says its act in words and draws no size', () => {
    const action = environmentView({ state: 'not-installed' }, desktop).action;
    expect(action).toMatchObject({ kind: 'install', label: w().common.engineDownload });
    expect(action).not.toHaveProperty('icon');
  });

  it('installing: one line, the step’s word on the left, the bytes of the whole install and the percent on the right, the stop button', () => {
    const bytes = { done: Math.round(1.2 * GIB), total: Math.round(4.1 * GIB) };
    const view = environmentView(
      installing({
        step: 'packages',
        index: 7,
        note: '+ torch==2.10.0',
        uv: { phase: 'Installed', count: 93 },
        bytes,
      }),
      desktop,
    );
    expect(view).toMatchObject({
      hero: true,
      run: {
        value: bytes.done / bytes.total,
        label: env().run.packages,
        figures: [w().web.shared.lib.hubSlot.progress('1,2', '4,1GB'), '29%'],
      },
      stop: true,
      action: null,
    });
    // the step's count, its heading, uv's count and the note are the line's tooltip
    const hint = view.run?.hint ?? '';
    expect(hint).toContain(env().run.stepOf(env().position('7', STEPS)));
    expect(hint).toContain(env().steps.packages);
    expect(hint).toContain('+ torch==2.10.0');
  });

  it('installing names the open file with its size, and says the step’s word alone while no total is known', () => {
    const open = { name: 'torch', size: Math.round(1.7 * GIB) };
    const named = environmentView(
      installing({ step: 'packages', index: 7, bytes: { done: 0, total: 3 * GIB, open } }),
      desktop,
    );
    expect(named.run?.label).toBe(env().run.file(env().llamaSteps.download, 'torch', '1,7GB'));
    const unknown = environmentView(installing(), desktop).run;
    expect(unknown).toMatchObject({ value: null, label: env().llamaSteps.download, figures: [] });
  });

  it('installing never draws the bar past full, and the bar follows the bytes only', () => {
    const over = environmentView(installing({ bytes: { done: 9 * GIB, total: 4 * GIB } }), desktop);
    expect(over.run?.value).toBe(1);
    // before the first step it says «Перевірка» with no bar
    const first = environmentView(installing({ step: 'preflight', index: 0, total: 0 }), desktop);
    expect(first.run).toMatchObject({ value: null, label: env().steps.preflight, hint: null });
  });

  it('failed: the reason on the screen and as a hint, copy and retry; no step line', () => {
    const view = environmentView(
      { state: 'failed', reason: 'uv pip sync failed, exit code 2', step: 'packages' },
      desktop,
    );
    expect(view).toMatchObject({
      hero: true,
      title: env().installFailed,
      run: null,
      hint: 'uv pip sync failed, exit code 2',
      reason: 'uv pip sync failed, exit code 2',
      meta: null,
      action: { kind: 'retry', label: env().retry, primary: false },
      copy: true,
    });
  });

  it('installed: only the ComfyUI cell (packages in step are not drawn), the latest version and no button', () => {
    const view = environmentView({ state: 'installed', version: 'v0.40.0', lock: LOCK }, desktop);
    expect(view.hero).toBe(false);
    expect(view.cells).toEqual([{ id: 'comfy', label: 'ComfyUI', value: 'v0.40.0', muted: false }]);
    expect(view).toMatchObject({
      latest: true,
      action: null,
      enabled: false,
      meta: null,
    });
  });

  it('needs sync: stale packages, a white «Оновити рушій» that syncs and what a replay may do', () => {
    const view = environmentView(
      { state: 'needs-sync', version: 'v0.40.0', lock: LOCK, shippedLock: 'b'.repeat(64) },
      desktop,
    );
    expect(view.cells[1]?.value).toBe(env().outdated);
    expect(view).toMatchObject({
      action: { kind: 'sync', label: w().web.shared.lib.engineWords.updateEngine, primary: true },
      meta: env().framesDiffer,
      enabled: true,
    });
  });

  it('offers no install, and no cost of one, on a PC with no card; a card that can draw keeps both', () => {
    const banner = (tier: HardwareBanner['tier'], act: HardwareBanner['act']): HardwareBanner => ({
      tier,
      title: '',
      facts: [],
      warnings: [],
      act,
      foot: null,
    });
    const none = environmentView(
      { state: 'not-installed' },
      { ...desktop, hardware: banner('none', 'connect-server') },
    );
    expect(none).toMatchObject({ action: null, meta: null });
    const small = environmentView(
      { state: 'not-installed' },
      { ...desktop, hardware: banner('small', 'download') },
    );
    // the row holds the download, whatever the PC's block says
    expect(small).toMatchObject({ action: { kind: 'install', primary: false }, meta: null });
    expect(environmentView({ state: 'not-installed' }, desktop)).toMatchObject({
      action: { kind: 'install', primary: false },
      meta: null,
    });
    // an engine that is there keeps its banner and its own update
    const stale = {
      state: 'needs-sync',
      version: 'v0.40.0',
      lock: LOCK,
      shippedLock: 'b'.repeat(64),
    } as const;
    const withNone = { ...desktop, hardware: banner('none', 'connect-server') };
    expect(environmentView(stale, withNone)).toMatchObject({
      hardware: withNone.hardware,
      action: { kind: 'sync' },
    });
  });

  it('a failure with a typed reason is worded with its way out, and keeps no English line on the screen', () => {
    const failed = {
      state: 'failed',
      reason: 'ENOSPC: no space left on device',
      step: 'packages',
      failure: { kind: 'disk-full', way: 'free-space' },
    } as const;
    expect(environmentView(failed, desktop)).toMatchObject({
      failure: { why: env().failure.diskFull, way: 'free-space' },
      reason: null,
      hint: 'ENOSPC: no space left on device',
      action: { kind: 'retry' },
    });
    // a kind with no words of its own, and a studio that named none, show the studio's line whole
    const other = { ...failed, failure: { kind: 'other', way: 'retry' } } as const;
    expect(environmentView(other, desktop)).toMatchObject({
      failure: { why: null, wayText: null },
      reason: 'ENOSPC: no space left on device',
    });
    expect(environmentView({ state: 'failed', reason: 'x' }, desktop)).toMatchObject({
      failure: null,
      reason: 'x',
    });
  });

  it('a busy queue disables the button and says why instead of the usual meta', () => {
    const busy = { ...desktop, busy: true };
    for (const status of [
      { state: 'not-installed' },
      { state: 'failed', reason: 'x' },
      { state: 'needs-sync', version: 'v1', lock: LOCK, shippedLock: LOCK },
    ] as const) {
      const view = environmentView(status, busy);
      expect(view).toMatchObject({ enabled: false, meta: env().busy });
      expect(view.action).not.toBeNull();
    }
  });

  it('a phone shows the same facts, no actions and no line about it', () => {
    const phone = { ...desktop, phone: true };
    for (const status of [
      { state: 'not-installed' },
      { state: 'failed', reason: 'x', step: 'venv' },
      { state: 'needs-sync', version: 'v1', lock: LOCK, shippedLock: LOCK },
    ] as const) {
      expect(environmentView(status, { ...phone, busy: true })).toMatchObject({
        action: null,
        stop: false,
        copy: false,
        meta: null,
      });
    }
    const running = environmentView(installing({ step: 'packages', index: 7 }), phone);
    // the facts stay: the progress line is drawn, the stop is not
    expect(running).toMatchObject({ stop: false, run: { label: env().run.packages } });
    expect(running.meta).toBeNull();
  });

  it('a phone whose right is off keeps the button, disabled, with the reason; with the right on it presses as the PC does, the folder and the report staying the PC’s', () => {
    const phone = { ...desktop, phone: true };
    const status = { state: 'not-installed' } as const;
    const off = environmentView(status, { ...phone, door: { open: false, reason: 'why' } });
    expect(off).toMatchObject({ enabled: false, refused: 'why', pc: false });
    expect(off.action).not.toBeNull();

    const on = environmentView(status, { ...phone, door: { open: true, reason: undefined } });
    expect(on).toMatchObject({ enabled: true, refused: null, pc: false });
    const failed = { state: 'failed', reason: 'x', step: 'venv' } as const;
    expect(
      environmentView(failed, { ...phone, door: { open: true, reason: undefined } }),
    ).toMatchObject({ copy: false, enabled: true });
    expect(
      environmentView(installing(), { ...phone, door: { open: true, reason: undefined } }).stop,
    ).toBe(true);

    expect(environmentView(status, desktop)).toMatchObject({ refused: null, pc: true });
  });
});

describe('the gear dot and the status slot', () => {
  it('lights for nothing installed, a failure and stale packages only', () => {
    expect(needsAttention({ state: 'not-installed' })).toBe(true);
    expect(needsAttention({ state: 'failed', reason: 'x' })).toBe(true);
    expect(
      needsAttention({ state: 'needs-sync', version: 'v1', lock: LOCK, shippedLock: LOCK }),
    ).toBe(true);
    expect(needsAttention(installing())).toBe(false);
    expect(needsAttention({ state: 'installed', version: 'v1', lock: LOCK })).toBe(false);
  });
});

describe('queue and engine', () => {
  it('knows a busy queue and a live engine', () => {
    const idle = {
      paused: false,
      running: null,
      queued: 0,
      waitingGpu: 0,
      llm: [],
      loaded: [],
      warming: null,
      waitingModel: 0,
      spell: null,
      turns: [],
    };
    expect(queueBusy(idle)).toBe(false);
    expect(queueBusy({ ...idle, queued: 1 })).toBe(true);
    expect(queueBusy({ ...idle, waitingGpu: 1 })).toBe(true);
    expect(queueBusy({ ...idle, running: 'job_0000000001' })).toBe(true);
    const call = {
      id: 'llm_0000000001',
      kind: 'prompt',
      state: 'running',
      label: 'a fox',
      author: 'user',
      createdAt: '2026-10-20T10:00:00.000Z',
    } as const;
    expect(queueBusy({ ...idle, llm: [call] })).toBe(true);
    expect(['stopped', 'failed'].map((state) => engineLive(state as never))).toEqual([
      false,
      false,
    ]);
    expect(['starting', 'loading', 'ready', 'stopping'].every((s) => engineLive(s as never))).toBe(
      true,
    );
  });
});

describe('runFor', () => {
  it('makes the call the action names, and a retry the one the failed status names', () => {
    expect(runFor('install', undefined)).toBe('install');
    expect(runFor('sync', { state: 'not-installed' })).toBe('sync');
    expect(runFor('retry', { state: 'failed', reason: 'x', retry: 'sync' })).toBe('sync');
    expect(runFor('retry', { state: 'failed', reason: 'x', retry: 'install' })).toBe('install');
    expect(runFor('retry', { state: 'failed', reason: 'x' })).toBe('install');
    expect(runFor('retry', undefined)).toBe('install');
  });
});

describe('reportOf', () => {
  it("names the step with its place and the studio's reason", () => {
    expect(reportOf({ state: 'failed', reason: 'exit code 2', step: 'packages' })).toBe(
      'Onart: the engine install failed\nstep: packages (7 of 11)\nreason: exit code 2',
    );
    expect(reportOf({ state: 'failed', reason: 'x' })).toBe(
      'Onart: the engine install failed\nreason: x',
    );
    expect(reportOf({ state: 'failed', reason: 'x', step: 'zzz' })).toContain('step: zzz\n');
    expect(
      reportOf({
        state: 'failed',
        reason: 'x',
        failure: { kind: 'network', way: 'retry' },
      }),
    ).toBe('Onart: the engine install failed\nkind: network\nway out: retry\nreason: x');
  });
});

describe('a failed run whose engine still stands', () => {
  it('does not light the gear or call the engine missing', () => {
    const standing = { state: 'failed', reason: 'x', version: 'v0.40.0', retry: 'sync' } as const;
    expect(needsAttention(standing)).toBe(false);
    expect(statusNote(standing)).toBeNull();
  });
});

describe('step labels', () => {
  it('has a label for every id of the contract, in order, and «Крок» for an unknown one', () => {
    expect(Object.keys(STEP_LABELS)).toEqual([...INSTALL_STEP_IDS]);
    expect(stepLabel('new-step')).toBe(env().steps.unknown);
    expect(stepLabel('toString')).toBe(env().steps.unknown);
  });
});
