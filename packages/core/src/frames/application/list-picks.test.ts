import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeFixedClock, makeMemoryFrames, makeMemoryProjects } from '../../testing/index.ts';
import { makeMemoryPickJournal } from '../testing/index.ts';
import { makeListPicks } from './list-picks.ts';

import type { Frame, FrameId, PickAction, ProjectId, ThreadId } from '@onart/contracts';

const AT = '2026-10-17T09:00:00.000Z';
const PROJECT = {
  id: 'prj_aaaaaaaaaa',
  slug: 'fern',
  name: 'fern',
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: 'E:\\out', wsl: '/mnt/e/out' },
  createdAt: AT,
} as const;
const MAIN = 'thr_aaaaaaaaaa';
const SECOND = 'thr_bbbbbbbbbb';
const idOf = (n: number): FrameId => `frm_000000000${String(n)}`;

const frame = (n: number, over: Partial<Frame> = {}): Frame =>
  ({
    id: idOf(n),
    projectId: PROJECT.id,
    threadId: MAIN,
    turnId: 'trn_aaaaaaaaaa',
    status: 'active',
    comment: null,
    files: {
      image: { win: `E:\\out\\t\\f${String(n)}.png`, wsl: `/mnt/e/out/t/f${String(n)}.png` },
      sidecar: { win: `E:\\out\\t\\f${String(n)}.json`, wsl: `/mnt/e/out/t/f${String(n)}.json` },
    },
    ...over,
  }) as unknown as Frame;

const setup = () => {
  const projects = makeMemoryProjects();
  projects.insert(PROJECT);
  const frames = makeMemoryFrames();
  const threadOf = (id: ThreadId): ProjectId | undefined =>
    id === MAIN || id === SECOND ? PROJECT.id : undefined;
  const journal = makeMemoryPickJournal(threadOf);
  const threads = {
    findBySlug: (projectId: ProjectId, slug: string) =>
      projectId === PROJECT.id && slug === 'main'
        ? { id: MAIN as ThreadId }
        : projectId === PROJECT.id && slug === 'second'
          ? { id: SECOND as ThreadId }
          : undefined,
  };
  makeFixedClock(AT);
  const add = (n: number, thread: ThreadId, action: PickAction, comment?: string | null) =>
    journal.append({
      frameId: idOf(n),
      threadId: thread,
      action,
      author: 'user',
      at: AT,
      ...(comment === undefined ? {} : { comment }),
    });
  return { frames, journal, add, list: makeListPicks({ frames, journal, projects, threads }) };
};

describe('picks.list', () => {
  it('lists the entries of the project with their frames and the frames liked, disliked or commented now', async () => {
    const s = setup();
    s.frames.insert(frame(1, { vote: 'like' }));
    s.frames.insert(frame(2, { comment: 'warmer' }));
    s.frames.insert(frame(3));
    s.frames.insert(frame(4, { vote: 'dislike' }));
    s.add(1, MAIN, 'like');
    s.add(2, MAIN, 'comment', 'warmer');
    s.add(3, SECOND, 'like');
    s.add(3, SECOND, 'clear');
    s.add(4, MAIN, 'dislike');

    const result = await s.list({ projectId: PROJECT.id });

    expect(result.changes.map((change) => [change.seq, change.action, change.frame.id])).toEqual([
      [1, 'like', idOf(1)],
      [2, 'comment', idOf(2)],
      [3, 'like', idOf(3)],
      [4, 'clear', idOf(3)],
      [5, 'dislike', idOf(4)],
    ]);
    expect(result.changes[1]).toMatchObject({ comment: 'warmer', frame: { comment: 'warmer' } });
    expect(result.changes[0]).not.toHaveProperty('comment');
    expect(result.current.map((one) => [one.id, one.vote])).toEqual([
      [idOf(1), 'like'],
      [idOf(2), undefined],
      [idOf(4), 'dislike'],
    ]);
    expect(result).toMatchObject({ lastSeq: 5, more: false });
    expect(result.current[0]).toEqual({
      id: idOf(1),
      name: 'f1',
      turnId: 'trn_aaaaaaaaaa',
      vote: 'like',
      status: 'active',
      comment: null,
      path: { win: 'E:\\out\\t\\f1.png', wsl: '/mnt/e/out/t/f1.png' },
    });
  });

  it('narrows to a thread by slug, for the changes and for the current frames', async () => {
    const s = setup();
    s.frames.insert(frame(1, { vote: 'like' }));
    s.frames.insert(frame(2, { vote: 'like', threadId: SECOND }));
    s.add(1, MAIN, 'like');
    s.add(2, SECOND, 'like');

    const result = await s.list({ projectId: PROJECT.id, thread: 'second' });

    expect(result.changes.map((change) => change.frameId)).toEqual([idOf(2)]);
    expect(result.current.map((one) => one.id)).toEqual([idOf(2)]);
    expect(result.lastSeq).toBe(2);
  });

  it('resumes after sinceSeq; with nothing new lastSeq is the newest seq and changes are empty', async () => {
    const s = setup();
    s.frames.insert(frame(1, { vote: 'like' }));
    s.add(1, MAIN, 'like');
    s.add(1, MAIN, 'comment', 'x');

    expect(
      (await s.list({ projectId: PROJECT.id, sinceSeq: 1 })).changes.map((c) => c.seq),
    ).toEqual([2]);
    expect(await s.list({ projectId: PROJECT.id, sinceSeq: 2 })).toMatchObject({
      lastSeq: 2,
      more: false,
      changes: [],
    });
    expect(
      await s.list({ projectId: PROJECT.id, sinceSeq: Number.MAX_SAFE_INTEGER }),
    ).toMatchObject({
      lastSeq: 2,
      changes: [],
    });
  });

  it('pages with limit: more is true and lastSeq is the last returned change until the end', async () => {
    const s = setup();
    s.frames.insert(frame(1));
    for (let i = 0; i < 5; i += 1) {
      s.add(1, MAIN, i % 2 === 0 ? 'like' : 'clear');
    }

    const first = await s.list({ projectId: PROJECT.id, limit: 2 });
    expect(first).toMatchObject({ more: true, lastSeq: 2 });
    expect(first.changes.map((c) => c.seq)).toEqual([1, 2]);
    const second = await s.list({ projectId: PROJECT.id, sinceSeq: first.lastSeq, limit: 2 });
    expect(second).toMatchObject({ more: true, lastSeq: 4 });
    const last = await s.list({ projectId: PROJECT.id, sinceSeq: second.lastSeq, limit: 2 });
    expect(last.changes.map((c) => c.seq)).toEqual([5]);
    expect(last).toMatchObject({ more: false, lastSeq: 5 });
  });

  it('is empty for a project with no picks', async () => {
    const s = setup();
    expect(await s.list({ projectId: PROJECT.id })).toEqual({
      lastSeq: 0,
      more: false,
      changes: [],
      current: [],
    });
  });

  it('answers NOT_FOUND for an unknown project and for an unknown thread', async () => {
    const s = setup();
    await expect(s.list({ projectId: 'prj_zzzzzzzzzz' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(s.list({ projectId: PROJECT.id, thread: 'nope' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
