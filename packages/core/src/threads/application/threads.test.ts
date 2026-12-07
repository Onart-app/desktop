import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  makeFixedClock,
  makeMemoryEventBus,
  makeMemoryProjects,
  makeMemoryThreads,
  makeMemoryTurns,
  makeSequentialIds,
} from '../../testing/index.ts';
import { makeEnsureThread } from './ensure-thread.ts';
import { makeGetThread } from './get-thread.ts';

const PROJECT = {
  id: 'prj_aaaaaaaaaa',
  slug: 'fern',
  name: 'fern',
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: 'E:\\out', wsl: '/mnt/e/out' },
  createdAt: '2026-10-16T11:00:00.000Z',
} as const;

const setup = () => {
  const projects = makeMemoryProjects();
  projects.insert(PROJECT);
  const threads = makeMemoryThreads();
  const turns = makeMemoryTurns();
  const clock = makeFixedClock('2026-10-16T12:00:00.000Z');
  const bus = makeMemoryEventBus(clock);
  return {
    threads,
    turns,
    bus,
    ensure: makeEnsureThread({ threads, projects, ids: makeSequentialIds(), clock, bus }),
    get: makeGetThread({ threads, turns }),
  };
};

describe('threads', () => {
  it('creates a thread by slug on first use and returns the same one after', async () => {
    const { ensure, get, threads } = setup();

    const thread = await ensure({ projectId: PROJECT.id, slug: 'red-scarf' });
    expect(thread).toEqual({
      id: 'thr_0000000001',
      projectId: PROJECT.id,
      slug: 'red-scarf',
      createdAt: '2026-10-16T12:00:00.000Z',
    });
    expect(await ensure({ projectId: PROJECT.id, slug: 'red-scarf' })).toEqual(thread);
    expect(threads.rows).toHaveLength(1);
    expect(await get({ id: thread.id })).toEqual({ thread, turns: [] });
  });

  it('publishes thread.created only when it makes the thread', async () => {
    const { ensure, bus } = setup();

    const thread = await ensure({ projectId: PROJECT.id, slug: 'red-scarf' });
    await ensure({ projectId: PROJECT.id, slug: 'red-scarf' });
    await expect(ensure({ projectId: 'prj_bbbbbbbbbb', slug: 'x' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    expect(bus.events).toEqual([
      { id: 1, type: 'thread.created', at: '2026-10-16T12:00:00.000Z', data: thread },
    ]);
  });

  it('lists the turns of a thread oldest first and none of another thread', async () => {
    const { ensure, get, turns } = setup();
    const thread = await ensure({ projectId: PROJECT.id, slug: 'red-scarf' });
    const other = await ensure({ projectId: PROJECT.id, slug: 'other' });
    const note = (id: `trn_${string}`, threadId: typeof thread.id) =>
      ({
        id,
        projectId: PROJECT.id,
        threadId,
        author: 'user',
        kind: 'note',
        message: id,
        createdAt: '2026-10-16T12:00:00.000Z',
      }) as const;
    turns.insert(note('trn_0000000001', thread.id));
    turns.insert(note('trn_0000000002', other.id));
    turns.insert(note('trn_0000000003', thread.id));

    expect((await get({ id: thread.id })).turns.map((turn) => turn.id)).toEqual([
      'trn_0000000001',
      'trn_0000000003',
    ]);
    expect(() => {
      turns.insert(note('trn_0000000001', thread.id));
    }).toThrow(expect.objectContaining({ code: 'CONFLICT' }) as Error);
  });

  it('answers NOT_FOUND for an unknown project or thread', async () => {
    const { ensure, get, threads } = setup();

    await expect(ensure({ projectId: 'prj_bbbbbbbbbb', slug: 'x' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(get({ id: 'thr_bbbbbbbbbb' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(threads.rows).toEqual([]);
  });
});
