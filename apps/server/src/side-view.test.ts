import { describe, expect, it } from 'vitest';

import { makeSideView } from './side-view.ts';

import type { SideResolver } from './side-view.ts';
import type {
  JobState,
  LlmTask,
  ModelMemory,
  QueueStatus,
  Side,
  StudioEvent,
} from '@onart/contracts';

const SESSION_JOB = 'job_sessionaaa';
const NORMAL_JOB = 'job_normalaaaa';
const SESSION_WORKSPACE = 'wsp_sessionaaa';
const NORMAL_WORKSPACE = 'wsp_normalaaaa';

/** The prompt of the session's helper call: it must appear in no view of the normal side. */
const MARKER = 'zzqxmarkerqxzz';

/** What the studio holds: the session has a running job and one waiting, the normal side one waiting. */
const resolver = (over: Partial<SideResolver> = {}): SideResolver => ({
  job: (id) => (id === NORMAL_JOB ? 'normal' : 'session'),
  turn: (id) => (id === 'trn_normalaaaa' ? 'normal' : 'session'),
  task: (task) => (task.projectId === 'prj_sessionaaaa' ? 'session' : 'normal'),
  workspace: (id) =>
    id === SESSION_WORKSPACE ? 'session' : id === NORMAL_WORKSPACE ? 'normal' : undefined,
  count: (side: Side, state: JobState) =>
    state === 'queued' ? (side === 'session' ? 1 : 1) : state === 'waiting_model' ? 0 : 0,
  progress: () => 0.4,
  lastUse: () => undefined,
  lane: () => [],
  chosen: () => new Set(),
  ...over,
});

const call = (id: LlmTask['id'], projectId: LlmTask['projectId'], label: string): LlmTask => ({
  id,
  kind: 'prompt',
  state: 'waiting',
  label,
  author: 'user',
  ...(projectId === undefined ? {} : { projectId }),
  createdAt: '2026-11-12T10:00:00.000Z',
});

/** A queue where the session's job runs, one job of each side waits, the session has a helper call waiting. */
const queue = (): QueueStatus => ({
  paused: false,
  running: SESSION_JOB,
  queued: 2,
  waitingGpu: 0,
  waitingModel: 0,
  llm: [
    call('llm_sessionaaa', 'prj_sessionaaaa', MARKER),
    call('llm_normalaaaa', undefined, 'prompt'),
  ],
  loaded: [],
  warming: null,
  spell: { startedAt: '2026-11-12T10:00:00.000Z', total: 5, done: 1, failed: 0, cancelled: 0 },
  turns: [
    { turnId: 'trn_sessionaaa', total: 3, done: 1, failed: 0, cancelled: 0 },
    { turnId: 'trn_normalaaaa', total: 2, done: 0, failed: 0, cancelled: 0 },
  ],
});

describe('the queue as a side reads it', () => {
  it('keeps the side’s own work in full and folds the other’s into one row with no id, label or time', () => {
    const normal = makeSideView(resolver(), 'normal').queue(queue());
    expect(normal).toMatchObject({ running: null, queued: 1, spell: { total: 2 } });
    expect(normal.llm.map((one) => one.id)).toEqual(['llm_normalaaaa']);
    expect(normal.turns.map((turn) => turn.turnId)).toEqual(['trn_normalaaaa']);
    expect(normal.other).toEqual({
      running: true,
      progress: 0.4,
      waiting: 1,
      helper: 1,
      items: 3,
      spell: { total: 3, done: 1, failed: 0, cancelled: 0 },
    });
    expect(JSON.stringify(normal)).not.toContain(MARKER);
    expect(JSON.stringify(normal)).not.toContain('sessionaaa');

    const session = makeSideView(resolver(), 'session').queue(queue());
    expect(session).toMatchObject({ running: SESSION_JOB, queued: 1, spell: { total: 3 } });
    expect(session.llm.map((one) => one.label)).toEqual([MARKER]);
    expect(session.other).toMatchObject({
      running: false,
      progress: null,
      waiting: 1,
      helper: 1,
      items: 2,
    });
  });

  it('counts every item the other side holds, a running job with no step yet and a waiting helper call included', () => {
    const noStep = resolver({ progress: () => null });
    expect(makeSideView(noStep, 'normal').queue(queue()).other).toMatchObject({
      running: true,
      progress: null,
      waiting: 1,
      helper: 1,
      items: 3,
    });
  });

  it('gives an agent the normal side’s view with no `other` at all, and no row when the other side holds nothing', () => {
    expect(makeSideView(resolver(), 'normal', true).queue(queue()).other).toBeNull();
    const idle = resolver({ count: () => 0, job: () => 'normal', task: () => 'normal' });
    expect(
      makeSideView(idle, 'normal').queue({ ...queue(), turns: [], spell: null }).other,
    ).toBeNull();
  });
});

/** A memory with three parts: one the session uses, one the session used last, one nobody noted. */
const memory = (): ModelMemory =>
  ({
    parts: [
      {
        key: 'diffusion:aaaaaaaaaaaaaaaa',
        name: 'Secret Model',
        file: 'secret.safetensors',
        models: ['secret'],
        use: { kind: 'job', jobId: SESSION_JOB, loras: 2 },
        neededBy: 0,
        error: { code: 'X', message: 'Secret Model failed' },
      },
      { key: 'vae:bbbbbbbbbbbbbbbb', name: 'Old VAE', models: ['old'], use: null, neededBy: 0 },
      { key: 'llm', name: 'gemma', models: [], use: null, neededBy: 0 },
    ],
    transitions: [
      { key: 'diffusion:aaaaaaaaaaaaaaaa', name: 'Secret Model', from: 'absent', to: 'loaded' },
      { key: 'llm', name: 'gemma', from: 'absent', to: 'loaded' },
    ],
    gpu: { holders: [{ who: 'ours', mb: 9000, names: ['Secret Model', 'gemma'] }] },
    ram: null,
  }) as unknown as ModelMemory;

describe('the memory as a side reads it', () => {
  it('shows the other side’s use as `other`, withholds the name of a part it used last, and keeps size and role', () => {
    const lastUse = (key: string): Side | undefined =>
      key.startsWith('diffusion') || key.startsWith('vae') ? 'session' : undefined;
    const seen = makeSideView(resolver({ lastUse }), 'normal').memory(memory());

    expect(seen.parts[0]).toMatchObject({ use: { kind: 'other' }, name: null, models: [] });
    expect(seen.parts[0]).not.toHaveProperty('file');
    expect(seen.parts[0]).not.toHaveProperty('error');
    expect(seen.parts[1]).toMatchObject({ use: null, name: null });
    expect(seen.parts[2]).toMatchObject({ name: 'gemma' });
    expect(seen.transitions.map((move) => move.key)).toEqual(['llm']);
    expect(seen.gpu?.holders[0]?.names).toEqual(['gemma']);
    expect(JSON.stringify(seen)).not.toContain('Secret');
    expect(JSON.stringify(seen)).not.toContain(SESSION_JOB);

    // the session side reads its own use in full, and the name stays with the side that used it
    const own = makeSideView(resolver({ lastUse }), 'session').memory(memory());
    expect(own.parts[0]).toMatchObject({ use: { kind: 'job', loras: 2 }, name: 'Secret Model' });
    // an agent never gets `other`
    expect(
      makeSideView(resolver({ lastUse }), 'normal', true).memory(memory()).parts[0]?.use,
    ).toBeNull();
  });

  it('refuses an unload of a withheld part without naming it', () => {
    const view = makeSideView(resolver({ lastUse: () => 'session' }), 'normal');
    const answer = view.act({
      started: [],
      refused: [{ key: 'vae:bbbbbbbbbbbbbbbb', code: 'IN_USE', message: 'Old VAE is in use' }],
    });
    expect(JSON.stringify(answer)).not.toContain('Old VAE');
  });
});

const event = (type: string, data: unknown, workspaceId?: string): StudioEvent =>
  ({
    id: 7,
    type,
    at: '2026-11-12T10:00:00.000Z',
    data,
    ...(workspaceId ? { workspaceId } : {}),
  }) as unknown as StudioEvent;

describe('the event stream as a side reads it', () => {
  it('drops an event of the other side’s workspace and passes a studio-wide one', () => {
    const normal = makeSideView(resolver(), 'normal');
    expect(normal.event(event('frame.created', {}, SESSION_WORKSPACE))).toBeUndefined();
    expect(normal.event(event('frame.created', {}, NORMAL_WORKSPACE))).toBeDefined();
    expect(normal.event(event('frame.created', {}, 'wsp_goneaaaaaa'))).toBeUndefined();
    expect(normal.event(event('settings.changed', {}))).toBeDefined();
    expect(
      makeSideView(resolver(), 'session').event(event('frame.created', {}, SESSION_WORKSPACE)),
    ).toBeDefined();
  });

  it('rewrites the queue and the memory events to the side with no workspace, so a session job’s status reaches a normal window as one row', () => {
    const seen = makeSideView(resolver(), 'normal').event(
      event('queue.status', queue(), SESSION_WORKSPACE),
    );
    expect(seen).toBeDefined();
    expect(seen).not.toHaveProperty('workspaceId');
    expect(JSON.stringify(seen)).not.toContain(MARKER);
    expect(seen?.type === 'queue.status' ? seen.data.other?.running : undefined).toBe(true);

    const changed = makeSideView(resolver({ lastUse: () => 'session' }), 'normal').event(
      event('memory.changed', {
        status: memory(),
        change: { key: 'llm', from: 'absent', to: 'loaded' },
      }),
    );
    expect(JSON.stringify(changed)).not.toContain('Secret');
    expect(changed?.type === 'memory.changed' ? changed.data.change : undefined).toBeNull();
  });
});
