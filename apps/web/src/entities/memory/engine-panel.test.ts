import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { fakeMemory, fakeMemoryPart } from '../../testing/fake-memory.ts';
import { engineRefusalWord, engineWords, enginePanelOf } from './engine-panel.ts';

import type { EngineContext } from './engine-panel.ts';
import type { EngineAbsence, EngineState, ModelMemory } from '@onart/contracts';

const PC: EngineContext = {
  pc: true,
  lost: false,
  calling: null,
  version: 'v0.40.0',
};

/** A status whose engine is in `state`, with the parts given. */
const engineIn = (
  state: EngineState,
  parts: ModelMemory['parts'] = [],
  absent: EngineAbsence | null = null,
): ModelMemory => fakeMemory({ engine: { state, absent, alert: null }, parts });

/** A model of ours the engine holds, 1,5GB. */
const heldModel = (): ModelMemory['parts'][number] =>
  fakeMemoryPart({
    key: 'StubUnet:0123456789abcdef',
    role: 'diffusion',
    name: 'Qwen',
    state: 'loaded',
    sizeMb: 1536,
  });

describe('the engine panel in each state', () => {
  it.each([
    // the line is the engine and its version whether it runs or not: the button says which
    ['stopped', { line: 'ComfyUI 0.40.0', icon: 'play', reason: null, busy: false }],
    ['starting', { line: 'ComfyUI 0.40.0', icon: 'play', reason: 'запускається', busy: true }],
    ['loading', { line: 'ComfyUI 0.40.0', icon: 'stop', reason: null, busy: false }],
    ['ready', { line: 'ComfyUI 0.40.0', icon: 'stop', reason: null, busy: false }],
    ['stopping', { line: 'ComfyUI 0.40.0', icon: 'stop', reason: 'зупиняється', busy: true }],
    // a failed engine keeps its word: no button tells it
    ['failed', { line: 'збій', icon: 'play', reason: null, busy: false }],
  ] as const)('%s: the line, the button and its reason', (state, { line, ...button }) => {
    const panel = enginePanelOf(engineIn(state), PC);
    expect(panel).toMatchObject({
      title: w().web.entities.memory.engines.diffusion,
      facts: [line],
      foreign: null,
    });
    expect(panel.button).toMatchObject(button);
  });

  it('carries the version’s mark only while the line is the version, never over a word of the engine’s own', () => {
    expect(enginePanelOf(engineIn('ready'), { ...PC, mark: 'update' }).mark).toBe('update');
    expect(enginePanelOf(engineIn('failed'), { ...PC, mark: 'latest' }).mark).toBeNull();
    expect(enginePanelOf(engineIn('ready'), PC).mark).toBeNull();
  });

  it('marks the files the engine holds that the studio did not load, with their names only in the tip', () => {
    const stranger = fakeMemoryPart({
      key: 'Outside:0123456789abcdef',
      role: 'diffusion',
      name: 'Чужа модель',
      file: 'outside.safetensors',
      untracked: true,
      state: 'loaded',
      sizeMb: 7066,
    });
    const panel = enginePanelOf(engineIn('ready', [heldModel(), stranger]), PC);
    expect(panel.foreign).toEqual({
      text: `+ 6,9GB ${w().web.entities.memory.engine.foreign}`,
      tip: 'outside.safetensors',
    });
  });

  it('refuses the start for the reason the status gives, and says it on the line', () => {
    const missing = enginePanelOf(engineIn('stopped', [], 'not-installed'), PC);
    const { engine } = w().web.entities.memory;
    const { engineWords: refusals } = w().web.shared.lib;
    expect(missing.facts).toEqual([engine.absent.notInstalled]);
    expect(missing.button).toMatchObject({ icon: 'play', reason: refusals.engineMissing });
    const failed = enginePanelOf(engineIn('stopped', [], 'failed'), PC);
    expect(failed.facts).toEqual([engine.absent.failed]);
    expect(failed.button?.reason).toBe(engine.installFailedRefusal);
    const installing = enginePanelOf(engineIn('stopped', [], 'installing'), PC);
    expect(installing.facts).toEqual([engine.absent.installing]);
    expect(installing.button?.reason).toBe(refusals.engineInstalling);
  });

  it('offers the start of an engine the status gives no reason against', () => {
    const panel = enginePanelOf(engineIn('stopped'), PC);
    expect(panel.facts).toEqual(['ComfyUI 0.40.0']);
    expect(panel.button).toMatchObject({ icon: 'play', reason: null });
  });

  it('draws the act in flight while its call waits its turn', () => {
    expect(enginePanelOf(engineIn('stopped'), { ...PC, calling: 'start' }).button).toMatchObject({
      icon: 'play',
      busy: true,
      reason: w().web.entities.memory.engine.starting,
    });
    expect(enginePanelOf(engineIn('ready'), { ...PC, calling: 'stop' }).button).toMatchObject({
      icon: 'stop',
      busy: true,
      reason: w().web.entities.memory.engine.stopping,
    });
  });

  it('refuses the button while the backend does not answer', () => {
    expect(enginePanelOf(engineIn('ready'), { ...PC, lost: true }).button?.reason).toBe(
      w().common.noLink,
    );
  });

  it('keeps the facts and draws no button on another device', () => {
    const panel = enginePanelOf(engineIn('ready', [heldModel()]), { ...PC, pc: false });
    expect(panel.button).toBeNull();
  });

  it('gives another device the button while its right is on, and refused with the reason while it is off', () => {
    const memory = engineIn('ready');
    const phone = { ...PC, pc: false };
    const shut = enginePanelOf(memory, { ...phone, door: { open: false, reason: 'why' } });
    expect(shut.button).toMatchObject({ act: 'stop', reason: 'why' });
    const open = enginePanelOf(memory, { ...phone, door: { open: true, reason: undefined } });
    expect(open.button).toMatchObject({ act: 'stop', reason: null });
  });

  it('refuses a stop while a job holds a part, before the click, but not while a helper writes', () => {
    const held = (use: ModelMemory['parts'][number]['use']) =>
      fakeMemoryPart({
        key: 'StubUnet:0123456789abcdef',
        role: 'diffusion',
        name: 'Qwen',
        state: 'loaded',
        use,
      });
    const job = held({ kind: 'job', jobId: 'job_0000000001', loras: 0 });
    const helper = held({ kind: 'llm', taskId: 'llm_0000000001', doing: 'write' });
    expect(enginePanelOf(engineIn('ready', [job]), PC).button).toMatchObject({
      icon: 'stop',
      reason: w().web.entities.memory.engine.jobRuns,
    });
    expect(enginePanelOf(engineIn('ready', [helper]), PC).button?.reason).toBeNull();
    expect(enginePanelOf(engineIn('stopped', [job]), PC).button?.reason).toBeNull();
  });
});

describe('the engine block carries every fact in the same slots', () => {
  const STUCK = fakeMemory({
    engine: {
      state: 'stopped',
      absent: null,
      alert: { by: 'cuda', waiting: 3, at: '2026-10-17T10:00:00.000Z' },
    },
  });

  it('after an exit with frames waiting: the alert icon, what ended it, the count in the tooltip, and the way out as the second button', () => {
    const panel = enginePanelOf(STUCK, PC);
    const waiting = w().web.entities.memory.engine.waiting(3, w().web.shared.lib.plural.frame(3));
    expect(panel).toMatchObject({
      icon: 'server',
      danger: true,
      facts: [w().web.entities.memory.engine.exit.cuda],
      exitTip: waiting,
      link: w().common.neededToMemory,
      bar: 'none',
      tip: waiting,
    });
    expect(panel.button).toMatchObject({ icon: 'play', reason: null });
    // once the engine runs again the exit is told no more
    const up = fakeMemory({
      engine: {
        state: 'ready',
        absent: null,
        alert: { by: 'cuda', waiting: 3, at: '2026-10-17T10:00:00.000Z' },
      },
    });
    expect(enginePanelOf(up, PC)).toMatchObject({
      danger: false,
      facts: ['ComfyUI 0.40.0'],
      link: null,
    });
  });

  it('a backend that does not answer is the line, tertiary, with the button refused and no mark', () => {
    const stranger = fakeMemoryPart({
      key: 'Outside:0123456789abcdef',
      role: 'diffusion',
      name: 'outside',
      untracked: true,
      sizeMb: 1024,
    });
    const panel = enginePanelOf(engineIn('ready', [stranger]), { ...PC, lost: true });
    expect(panel).toMatchObject({
      facts: [w().common.backendLost],
      tone: 'tertiary',
      foreign: null,
      link: null,
      bar: 'none',
    });
    expect(panel.button).toMatchObject({ reason: w().common.noLink });
  });
});

describe('the toast of a refused engine act', () => {
  it('words the studio code, never its line', () => {
    expect(engineRefusalWord('stop', { code: 'CONFLICT', message: 'a job runs' })).toBe(
      engineWords().jobRuns,
    );
    expect(engineRefusalWord('start', { code: 'ENGINE_UNAVAILABLE' })).toBe(engineWords().missing);
    expect(
      engineRefusalWord('start', {
        code: 'ENGINE_UNAVAILABLE',
        data: { exitCode: 2, reason: 'engine-flags', flags: ['--cuda-device', '9'] },
      }),
    ).toContain('--cuda-device 9');
    expect(engineRefusalWord('start', new Error('boom'))).toBe(engineWords().failedStart);
    expect(engineRefusalWord('stop', { code: 'ENGINE_FAILED' })).toBe(engineWords().failedStop);
  });
});
