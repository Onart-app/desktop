import { EVENT_TYPES } from '@onart/contracts';
import { QueryClient } from '@tanstack/vue-query';
import { createPinia, setActivePinia } from 'pinia';
import { describe, expect, it, vi } from 'vitest';

import { createStudioQueries } from '../shared/api/index.ts';
import { w } from '../shared/i18n/index.ts';
import { showSide, useFinishedStore, useNotificationStore } from '../shared/lib/index.ts';
import { fakeFrame, fakeId, fakeJob } from '../testing/fake-gallery.ts';
import { makeFakeQueue } from '../testing/fake-queue.ts';
import { applyEvent, invalidatedBy } from './event-cache.ts';

import type { EventType, SystemStatus } from '@onart/contracts';

const AT = '2026-10-17T10:00:00.000Z';

/** A query client over the fake studio's cache keys, with its `system.status` and `jobs.list` seeded. */
function setup() {
  const queue = makeFakeQueue();
  const orpc = createStudioQueries(queue.client);
  const queryClient = new QueryClient();
  const statusKey = orpc.system.status.key({ type: 'query' });
  queryClient.setQueryData(statusKey, structuredClone(queue.gallery.studio.status));
  return { queue, orpc, queryClient, statusKey };
}

const event = (type: string, data: unknown, id = 1, workspaceId?: string) =>
  ({ id, type, at: AT, data, ...(workspaceId === undefined ? {} : { workspaceId }) }) as never;

describe('applyEvent', () => {
  it('writes an environment.status event into the cache as it is, without refetching', () => {
    const { orpc, queryClient } = setup();
    const key = orpc.environment.status.key({ type: 'query' });
    const installing = {
      state: 'installing',
      step: 'packages',
      index: 7,
      total: 10,
      label: 'packages',
      uv: { phase: 'Installed', count: 93 },
    };
    applyEvent(queryClient, orpc, event('environment.status', installing));
    expect(queryClient.getQueryData(key)).toEqual(installing);
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
  });

  it('patches system.status from queue, engine and gpu events without refetching', () => {
    const { orpc, queryClient, statusKey } = setup();

    applyEvent(
      queryClient,
      orpc,
      event('queue.status', { paused: true, running: null, queued: 2, waitingGpu: 1, llm: [] }),
    );
    applyEvent(
      queryClient,
      orpc,
      event('engine.status', { kind: 'stub', state: 'loading', model: 'stub' }),
    );
    applyEvent(
      queryClient,
      orpc,
      event('gpu.status', { name: 'RTX', totalMb: 12_288, freeMb: 6000, foreign: [] }),
    );

    const status = queryClient.getQueryData<SystemStatus>(statusKey);
    expect(status?.queue).toEqual({
      paused: true,
      running: null,
      queued: 2,
      waitingGpu: 1,
      llm: [],
    });
    expect(status?.engine.state).toBe('loading');
    expect(status?.gpu?.freeMb).toBe(6000);
    expect(queryClient.getQueryState(statusKey)?.isInvalidated).toBe(false);
  });

  it('writes every job update into the list of active jobs and never refetches it', () => {
    const { orpc, queryClient } = setup();
    const running = fakeJob({
      state: 'running',
      progress: { phase: 'running', step: 1, steps: 10 },
    });
    const key = orpc.jobs.list.key({ type: 'query', input: { states: ['running'], limit: 200 } });
    queryClient.setQueryData(key, [running]);

    applyEvent(
      queryClient,
      orpc,
      event('job.updated', { ...running, progress: { phase: 'running', step: 5, steps: 10 } }),
    );
    expect(queryClient.getQueryData<(typeof running)[]>(key)?.[0]?.progress?.step).toBe(5);
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);

    const next = fakeJob({ state: 'running' });
    applyEvent(queryClient, orpc, event('job.updated', next));
    expect(queryClient.getQueryData<(typeof running)[]>(key)?.map((job) => job.id)).toEqual([
      running.id,
      next.id,
    ]);

    applyEvent(queryClient, orpc, event('job.updated', { ...running, state: 'done' }));
    expect(queryClient.getQueryData<(typeof running)[]>(key)?.map((job) => job.id)).toEqual([
      next.id,
    ]);
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
  });

  it('makes the turns and threads stale when a turn is created', () => {
    const { orpc, queryClient } = setup();
    const turnsKey = orpc.turns.list.key({ type: 'query', input: { projectId: 'prj_0000000001' } });
    const threadKey = orpc.threads.get.key({ type: 'query', input: { id: 'thr_0000000001' } });
    queryClient.setQueryData(turnsKey, { items: [], nextCursor: null });
    queryClient.setQueryData(threadKey, {});

    applyEvent(queryClient, orpc, event('turn.created', {}));

    expect(queryClient.getQueryState(turnsKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(threadKey)?.isInvalidated).toBe(true);
  });

  it.each(['turn.created', 'frame.created', 'frame.updated'])(
    'makes the projects list stale on %s: its entries carry the activity and the counts',
    (type) => {
      const { orpc, queryClient } = setup();
      const key = orpc.projects.list.key({ type: 'query' });
      queryClient.setQueryData(key, []);

      applyEvent(queryClient, orpc, event(type, {}));

      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    },
  );

  it('reads the open viewer’s record again on frame.created: a version that takes the main moves the marks', () => {
    const { orpc, queryClient } = setup();
    const key = orpc.frames.get.key({ type: 'query', input: { id: 'frm_0000000001' } });
    queryClient.setQueryData(key, fakeFrame());

    applyEvent(queryClient, orpc, event('frame.created', {}));

    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it('reads again on frame.updated only the records of the frames it names, and all of them when it names none', () => {
    const { orpc, queryClient } = setup();
    const named = orpc.frames.get.key({ type: 'query', input: { id: 'frm_0000000001' } });
    const other = orpc.frames.get.key({ type: 'query', input: { id: 'frm_0000000002' } });
    const seed = (): void => {
      queryClient.setQueryData(named, fakeFrame());
      queryClient.setQueryData(other, fakeFrame());
    };
    seed();

    applyEvent(queryClient, orpc, event('frame.updated', { ids: ['frm_0000000001'] }));

    expect(queryClient.getQueryState(named)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(other)?.isInvalidated).toBe(false);

    seed();
    applyEvent(queryClient, orpc, event('frame.updated', {}));

    expect(queryClient.getQueryState(named)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(other)?.isInvalidated).toBe(true);
  });

  it('swaps the tile of a card whose main passed on, and reads its history and groups again', () => {
    const { orpc, queryClient } = setup();
    const root = fakeFrame({ projectId: 'prj_0000000001' });
    const next = fakeFrame({ projectId: 'prj_0000000001', cardId: root.id, versionCount: 2 });
    const listKey = orpc.frames.list.key({ type: 'infinite', input: { limit: 60 } });
    queryClient.setQueryData(listKey, {
      pages: [{ items: [root], nextCursor: null }],
      pageParams: [undefined],
    });
    const versions = orpc.frames.versions.key({ type: 'query', input: { id: root.id } });
    const turns = orpc.turns.list.key({ type: 'query', input: { projectId: 'prj_0000000001' } });
    queryClient.setQueryData(versions, { cardId: root.id, items: [] });
    queryClient.setQueryData(turns, { items: [], nextCursor: null });

    applyEvent(
      queryClient,
      orpc,
      event('frame.mainChanged', {
        cardId: root.id,
        projectId: next.projectId,
        main: next,
        previousId: root.id,
      }),
    );

    const data = queryClient.getQueryData<{ pages: { items: { id: string }[] }[] }>(listKey);
    expect(data?.pages[0]?.items.map((item) => item.id)).toEqual([next.id]);
    expect(queryClient.getQueryState(versions)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(turns)?.isInvalidated).toBe(true);
  });

  it('tells the version signal a seed of a request’s own card as its own, and an edit’s version as none', () => {
    setActivePinia(createPinia());
    showSide('normal');
    const { orpc, queryClient } = setup();
    const card = fakeId('crd', 5);
    const seed = fakeJob({ state: 'running', batch: true, cardId: card });
    const edit = fakeJob({ state: 'running', cardId: card });
    const key = orpc.jobs.list.key({ type: 'query', input: { states: ['running'], limit: 200 } });
    queryClient.setQueryData(key, [seed, edit]);
    const versions = { note: vi.fn() };
    const made = (jobId: string) => fakeFrame({ cardId: card, main: false, jobId });

    applyEvent(queryClient, orpc, event('frame.created', made(seed.id)), { versions });
    applyEvent(queryClient, orpc, event('frame.created', made(edit.id)), { versions });

    expect(versions.note.mock.calls.map((call): unknown => call[2])).toEqual([true, false]);
  });

  it('hands a created turn to the note listener (which keeps the agents’ notes)', () => {
    const { orpc, queryClient } = setup();
    const note = vi.fn();
    const turn = (kind: string, author: string) => ({
      id: 'trn_0000000001',
      kind,
      projectId: 'prj_0000000001',
      threadId: 'thr_0000000001',
      author,
      message: 'hi',
      createdAt: '2026-10-17T10:00:00.000Z',
    });
    applyEvent(queryClient, orpc, event('turn.created', turn('note', 'agent:claude')), {
      notes: { note },
    });
    expect(note).toHaveBeenCalledTimes(1);
    expect(note.mock.calls[0]?.[0]).toMatchObject({ kind: 'note', author: 'agent:claude' });
  });

  it('tells the bell once of a failed generation, in the words of its queue row, and of no other end', () => {
    setActivePinia(createPinia());
    const { orpc, queryClient } = setup();
    const finished = useFinishedStore();
    const failed = fakeJob({ state: 'failed', prompt: 'a red fox' });
    applyEvent(queryClient, orpc, event('job.updated', fakeJob({ state: 'done' })), { finished });
    applyEvent(queryClient, orpc, event('job.updated', failed), { finished });
    applyEvent(queryClient, orpc, event('job.updated', failed), { finished });
    expect(useNotificationStore().rows.map((row) => [row.text, row.tone, row.count])).toEqual([
      [`${w().web.entities.frame.job.failed}: a red fox`, 'failed', 1],
    ]);
  });

  it('puts a job on its own side, by its workspace and not by the screen: a session job that fails while a normal project shows is the session’s', () => {
    setActivePinia(createPinia());
    const { orpc, queryClient } = setup();
    const session = 'wsp_000000000s';
    queryClient.setQueryData(orpc.anonymous.status.key({ type: 'query' }), {
      active: true,
      workspaceId: session,
      unsaved: 0,
    });
    const finished = useFinishedStore();
    const mine = fakeJob({ state: 'done' });
    const theirs = fakeJob({ state: 'failed', prompt: 'a secret fox' });
    const versions = { note: vi.fn() };
    applyEvent(queryClient, orpc, event('job.updated', mine), { finished });
    applyEvent(queryClient, orpc, event('job.updated', theirs, 1, session), { finished });
    applyEvent(queryClient, orpc, event('frame.created', fakeFrame({}), 1, session), { versions });

    showSide('normal');
    expect(finished.rows.map((row) => row.job.id)).toEqual([mine.id]);
    expect(useNotificationStore().rows).toEqual([]);
    expect(versions.note).not.toHaveBeenCalled();
    showSide('session');
    expect(finished.rows.map((row) => row.job.id)).toEqual([theirs.id]);
    expect(useNotificationStore().rows.map((row) => row.text)).toEqual([
      `${w().web.entities.frame.job.failed}: a secret fox`,
    ]);
    showSide('normal');
  });

  it('makes every query stale on stream.reset, the status among them', () => {
    const { orpc, queryClient, statusKey } = setup();
    const framesKey = orpc.frames.list.key({ type: 'query', input: {} });
    queryClient.setQueryData(framesKey, { items: [], nextCursor: null });

    applyEvent(queryClient, orpc, event('stream.reset', { requestedAfter: 3, oldestKept: 9 }));

    expect(queryClient.getQueryState(statusKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(framesKey)?.isInvalidated).toBe(true);
  });
  it('makes the session forget the downloads it believed running on stream.reset', () => {
    const { orpc, queryClient } = setup();
    const downloads = { note: vi.fn(), reset: vi.fn() };
    const run = { note: vi.fn(), reset: vi.fn() };

    applyEvent(queryClient, orpc, event('stream.reset', { requestedAfter: 3, oldestKept: 9 }), {
      downloads,
      run,
    });

    expect(downloads.reset).toHaveBeenCalledTimes(1);
    expect(run.reset).toHaveBeenCalledTimes(1);
  });
  it('reads the collections and their counts again when a frame, a project or a workspace changes what they hold', () => {
    const { orpc, queryClient } = setup();
    const key = orpc.collections.list.key({ type: 'query', input: {} });
    for (const [type, data] of [
      ['frame.updated', { frame: fakeFrame() }],
      ['project.created', { id: 'prj_0000000001' }],
      ['project.deleted', { id: 'prj_0000000001', frames: 3, assets: 0 }],
      ['workspace.changed', { id: 'wsp_0000000001' }],
    ] as const) {
      queryClient.setQueryData(key, []);
      applyEvent(queryClient, orpc, event(type, data));
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    }
  });

  it('refetches the projects on project.updated, and everything a deleted project held on project.deleted', () => {
    const { orpc, queryClient } = setup();
    const keys = {
      projects: orpc.projects.list.key({ type: 'query' }),
      frames: orpc.frames.list.key({ type: 'query', input: {} }),
      turns: orpc.turns.list.key({ type: 'query', input: { projectId: 'prj_0000000001' } }),
      picks: orpc.picks.list.key({ type: 'query', input: { projectId: 'prj_0000000001' } }),
      jobs: orpc.jobs.list.key({ type: 'query', input: {} }),
    };
    const ensure = orpc.threads.ensure.key({
      type: 'query',
      input: { projectId: 'prj_0000000001', slug: 'main' },
    });
    const seed = (): void => {
      for (const key of [...Object.values(keys), ensure]) {
        queryClient.setQueryData(key, { items: [] });
      }
    };
    const stale = (name: keyof typeof keys): boolean | undefined =>
      queryClient.getQueryState(keys[name])?.isInvalidated;

    seed();
    applyEvent(queryClient, orpc, event('project.updated', { id: 'prj_0000000001' }));
    expect(stale('projects')).toBe(true);
    expect(stale('frames')).toBe(false);

    seed();
    applyEvent(
      queryClient,
      orpc,
      event('project.deleted', { id: 'prj_0000000001', frames: 3, assets: 0 }),
    );
    expect(Object.keys(keys).map((name) => stale(name as keyof typeof keys))).toEqual(
      Object.keys(keys).map(() => true),
    );
    // the deleted project's thread is not asked again (the studio answers NOT_FOUND)
    expect(queryClient.getQueryState(ensure)?.isInvalidated).toBe(false);
  });
});

describe('the event types', () => {
  /** The types `applyEvent` handles before the table: `patchStatus`, `applyModelEvent`, `applyHubEvent`, `applyAgentEvent` and `stream.reset`. */
  const HANDLED_ELSEWHERE: readonly EventType[] = [
    'engine.status',
    'queue.status',
    'gpu.status',
    'memory.changed',
    'environment.status',
    'update.status',
    'gallery.move',
    'folders.move',
    'transfer.status',
    'report.status',
    'ui.command',
    'models.download',
    'models.files',
    'loras.download',
    'loras.hub',
    'helpers.download',
    'helpers.hub',
    'update.download',
    'engine.download',
    'llama.download',
    'llm.server',
    'llm.download',
    'llm.hub',
    'agent.mcp',
    'agent.call',
    'stream.reset',
  ];

  it('each has a row of the invalidation table or is handled before it, never both', () => {
    const rows = new Set(Object.keys(invalidatedBy));
    const elsewhere = new Set<string>(HANDLED_ELSEWHERE);
    for (const type of EVENT_TYPES) {
      expect(rows.has(type) !== elsewhere.has(type), type).toBe(true);
    }
    expect([...rows].every((type) => (EVENT_TYPES as readonly string[]).includes(type))).toBe(true);
    expect(rows.size + elsewhere.size).toBe(EVENT_TYPES.length);
  });
});

describe('frame.updated', () => {
  const pages = (...items: ReturnType<typeof fakeFrame>[]) => ({
    pages: [{ items, nextCursor: null }],
    pageParams: [undefined],
  });

  it('patches the changed frame into the loaded pages, drops it from a list its vote leaves, and reads no list', () => {
    const { orpc, queryClient } = setup();
    const frame = fakeFrame({ projectId: 'prj_0000000001', vote: 'like' });
    const everything = orpc.frames.list.key({ type: 'infinite', input: { limit: 60 } });
    const liked = orpc.frames.list.key({ type: 'infinite', input: { limit: 60, vote: 'like' } });
    queryClient.setQueryData(everything, pages(frame));
    queryClient.setQueryData(liked, pages(frame));
    const unliked = { ...frame, vote: undefined };

    applyEvent(queryClient, orpc, event('frame.updated', { ids: [frame.id], frames: [unliked] }));

    expect(queryClient.getQueryData<ReturnType<typeof pages>>(everything)?.pages[0]?.items).toEqual(
      [unliked],
    );
    expect(queryClient.getQueryData<ReturnType<typeof pages>>(liked)?.pages[0]?.items).toEqual([]);
    expect(queryClient.getQueryState(everything)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(liked)?.isInvalidated).toBe(false);
  });

  it('reads the counting pages again for a star that arrives with its frame, so the rail’s count follows at once', () => {
    const { orpc, queryClient } = setup();
    const frame = fakeFrame({ projectId: 'prj_0000000001', favorite: true });
    const stars = orpc.frames.list.key({
      type: 'query',
      input: { favorite: true, workspaceId: 'wsp_0000000001', limit: 500 },
    });
    const list = orpc.frames.list.key({ type: 'infinite', input: { limit: 60 } });
    queryClient.setQueryData(stars, { items: [frame], nextCursor: null });
    queryClient.setQueryData(list, pages(frame));

    applyEvent(
      queryClient,
      orpc,
      event('frame.updated', { ids: [frame.id], frames: [{ ...frame, favorite: false }] }),
    );

    expect(queryClient.getQueryState(stars)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(list)?.isInvalidated).toBe(false);
  });

  it('reads the lists again when the event names ids only (a move or a purge)', () => {
    const { orpc, queryClient } = setup();
    const frame = fakeFrame({ projectId: 'prj_0000000001' });
    const key = orpc.frames.list.key({ type: 'infinite', input: { limit: 60 } });
    queryClient.setQueryData(key, pages(frame));

    applyEvent(queryClient, orpc, event('frame.updated', { ids: [frame.id] }));

    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  });
});
