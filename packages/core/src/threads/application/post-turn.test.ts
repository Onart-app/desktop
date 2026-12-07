import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  makeFixedClock,
  makeMemoryEventBus,
  makeMemoryFrames,
  makeMemoryProjects,
  makeMemoryThreads,
  makeMemoryTurns,
  makeSequentialIds,
} from '../../testing/index.ts';
import { makeEnsureThread } from './ensure-thread.ts';
import { makePostTurn } from './post-turn.ts';

import type { Frame, FrameId, Turn } from '@onart/contracts';

const PROJECT = {
  id: 'prj_aaaaaaaaaa',
  slug: 'fern',
  name: 'fern',
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: 'E:\\out', wsl: '/mnt/e/out' },
  createdAt: '2026-10-16T11:00:00.000Z',
} as const;
const OTHER = { ...PROJECT, id: 'prj_bbbbbbbbbb', slug: 'other' } as const;
const idOf = (n: number): FrameId => `frm_000000000${String(n)}`;

const frame = (n: number, over: Partial<Frame> = {}): Frame =>
  ({
    id: idOf(n),
    projectId: PROJECT.id,
    threadId: 'thr_0000000001',
    turnId: 'trn_aaaaaaaaaa',
    status: 'active',
    vote: 'like',
    comment: 'keep',
    files: {
      image: { win: `E:\\out\\t\\f${String(n)}.png`, wsl: `/mnt/e/out/t/f${String(n)}.png` },
      sidecar: { win: `E:\\out\\t\\f${String(n)}.json`, wsl: `/mnt/e/out/t/f${String(n)}.json` },
    },
    ...over,
  }) as unknown as Frame;

const generate = (id: Turn['id'], threadId: Turn['threadId'], author: Turn['author']): Turn => ({
  kind: 'generate',
  id,
  projectId: PROJECT.id,
  threadId,
  author,
  createdAt: '2026-10-16T12:00:00.000Z',
  request: {
    projectId: PROJECT.id,
    threadId,
    model: 'stub',
    mode: 'pattern',
    prompt: 'p',
  },
  jobIds: [],
});

const setup = () => {
  const projects = makeMemoryProjects();
  projects.insert(PROJECT);
  projects.insert(OTHER);
  const threads = makeMemoryThreads();
  const turns = makeMemoryTurns();
  const frames = makeMemoryFrames();
  const ids = makeSequentialIds();
  const clock = makeFixedClock('2026-10-17T10:00:00.000Z');
  const bus = makeMemoryEventBus(clock);
  const ensureThread = makeEnsureThread({ threads, projects, ids, clock, bus });
  return {
    threads,
    turns,
    frames,
    bus,
    ensureThread,
    post: makePostTurn({ threads, turns, frames, projects, ensureThread, ids, clock, bus }),
  };
};

const INPUT = { projectId: PROJECT.id, author: 'agent:claude', message: 'three variants' } as const;

describe('turns.post', () => {
  it('stores a note with the frames it names, answers them as picks and publishes turn.created', async () => {
    const s = setup();
    s.frames.insert(frame(1));
    s.frames.insert(frame(2, { vote: undefined, comment: null }));

    const result = await s.post({ ...INPUT, frameIds: [idOf(2), idOf(1), idOf(2)] });

    expect(result.turn).toEqual({
      kind: 'note',
      id: 'trn_0000000002',
      projectId: PROJECT.id,
      threadId: 'thr_0000000001',
      author: 'agent:claude',
      message: 'three variants',
      createdAt: '2026-10-17T10:00:00.000Z',
      frameIds: [idOf(2), idOf(1)],
    });
    expect(result.frames.map((one) => [one.id, one.name, one.vote, one.comment])).toEqual([
      [idOf(2), 'f2', undefined, null],
      [idOf(1), 'f1', 'like', 'keep'],
    ]);
    expect(s.turns.rows).toEqual([result.turn]);
    expect(s.bus.events.map((event) => event.type)).toEqual(['thread.created', 'turn.created']);
    expect(s.bus.events.at(-1)?.data).toEqual(result.turn);
  });

  it('uses the main thread by default, created on first use, and a named thread otherwise', async () => {
    const s = setup();
    await s.post(INPUT);
    await s.post({ ...INPUT, thread: 'red-scarf' });

    expect(s.threads.rows.map((thread) => thread.slug)).toEqual(['main', 'red-scarf']);
  });

  it("is about the author's newest generation turn in the thread by default", async () => {
    const s = setup();
    const thread = await s.ensureThread({ projectId: PROJECT.id, slug: 'main' });
    s.turns.insert(generate('trn_1111111111', thread.id, 'agent:claude'));
    s.turns.insert(generate('trn_2222222222', thread.id, 'agent:claude'));
    s.turns.insert(generate('trn_3333333333', thread.id, 'user'));
    s.turns.insert(generate('trn_4444444444', thread.id, 'agent:fern'));

    const result = await s.post(INPUT);

    expect(result.turn).toMatchObject({ aboutTurnId: 'trn_2222222222' });
    const fern = await s.post({ ...INPUT, author: 'agent:fern' });
    expect(fern.turn).toMatchObject({ aboutTurnId: 'trn_4444444444' });
  });

  it('is a standalone note when the author has no turn in the thread', async () => {
    const s = setup();
    const thread = await s.ensureThread({ projectId: PROJECT.id, slug: 'main' });
    s.turns.insert(generate('trn_3333333333', thread.id, 'user'));

    const result = await s.post(INPUT);
    const fresh = await s.post({ ...INPUT, thread: 'elsewhere' });

    expect(result.turn).not.toHaveProperty('aboutTurnId');
    expect(fresh.turn).not.toHaveProperty('aboutTurnId');
  });

  it('never makes a note about a note: the newest generation turn is picked', async () => {
    const s = setup();
    const thread = await s.ensureThread({ projectId: PROJECT.id, slug: 'main' });
    s.turns.insert(generate('trn_1111111111', thread.id, 'agent:claude'));
    await s.post(INPUT);

    const second = await s.post(INPUT);

    expect(second.turn).toMatchObject({ aboutTurnId: 'trn_1111111111' });
  });

  it("puts a note about a turn in that turn's thread, and refuses another thread", async () => {
    const s = setup();
    const thread = await s.ensureThread({ projectId: PROJECT.id, slug: 'second' });
    s.turns.insert(generate('trn_3333333333', thread.id, 'user'));

    const result = await s.post({ ...INPUT, about: 'trn_3333333333' });

    expect(result.turn).toMatchObject({ aboutTurnId: 'trn_3333333333', threadId: thread.id });
    await expect(
      s.post({ ...INPUT, about: 'trn_3333333333', thread: 'main' }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('refuses an unknown or foreign `about`, and one that is not a generation turn', async () => {
    const s = setup();
    const thread = await s.ensureThread({ projectId: PROJECT.id, slug: 'main' });
    s.turns.insert({ ...generate('trn_3333333333', thread.id, 'user'), projectId: OTHER.id });
    s.turns.insert({
      kind: 'note',
      id: 'trn_5555555555',
      projectId: PROJECT.id,
      threadId: thread.id,
      author: 'agent:claude',
      message: 'x',
      createdAt: '2026-10-16T12:00:00.000Z',
    });

    await expect(s.post({ ...INPUT, about: 'trn_9999999999' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(s.post({ ...INPUT, about: 'trn_3333333333' })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(s.post({ ...INPUT, about: 'trn_5555555555' })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('refuses a frame of another project as INVALID_INPUT and an unknown one as NOT_FOUND, storing nothing', async () => {
    const s = setup();
    s.frames.insert(frame(1, { projectId: OTHER.id }));

    await expect(s.post({ ...INPUT, frameIds: [idOf(1)] })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
    await expect(s.post({ ...INPUT, frameIds: [idOf(9)] })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(s.turns.rows).toEqual([]);
    expect(s.threads.rows).toEqual([]);
    expect(s.bus.events).toEqual([]);
  });

  it('answers NOT_FOUND for an unknown project and INVALID_INPUT for a blank message', async () => {
    const s = setup();
    await expect(s.post({ ...INPUT, projectId: 'prj_zzzzzzzzzz' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(s.post({ ...INPUT, message: '  \n ' })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('trims the message and leaves frameIds out when none are named', async () => {
    const s = setup();

    const { turn } = await s.post({ ...INPUT, message: '  done \n' });

    expect(turn).toMatchObject({ message: 'done' });
    expect(turn).not.toHaveProperty('frameIds');
  });
});
