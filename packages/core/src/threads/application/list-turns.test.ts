import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeMemoryProjects } from '../../testing/index.ts';
import { makeListTurns } from './list-turns.ts';

import type { GenerateTurn, NoteTurn, TurnFeed, TurnFeedItem } from './ports.ts';

const turn = (over: Partial<GenerateTurn['request']> = {}, jobs = 2): GenerateTurn => ({
  kind: 'generate',
  id: 'trn_aaaaaaaaaa',
  projectId: 'prj_aaaaaaaaaa',
  threadId: 'thr_aaaaaaaaaa',
  author: 'agent:fern',
  createdAt: '2026-10-16T12:00:00.000Z',
  request: {
    projectId: 'prj_aaaaaaaaaa',
    threadId: 'thr_aaaaaaaaaa',
    model: 'stub',
    mode: 'pattern',
    prompt: 'fur coat',
    ...over,
  },
  jobIds: Array.from({ length: jobs }, (_, i) => `job_000000000${String(i)}` as const),
});

const FRAME = {
  id: 'frm_0000000001',
  status: 'active',
  comment: null,
  width: 512,
  height: 640,
} as const;

const entry = (t: GenerateTurn): Extract<TurnFeedItem, { kind: 'generate' }> => ({
  kind: 'generate',
  turn: t,
  notes: [],
  frames: [FRAME],
  jobs: [
    { id: 'job_0000000000', state: 'running', progress: { phase: 'running', step: 2, steps: 6 } },
  ],
});

const listOf = (entries: TurnFeedItem[], nextCursor: string | null = null) => {
  const calls: unknown[] = [];
  const feed: TurnFeed = {
    page: (filter) => {
      calls.push(filter);
      return { items: entries, nextCursor };
    },
  };
  const projects = makeMemoryProjects();
  projects.insert({
    id: 'prj_aaaaaaaaaa',
    slug: 'fern',
    name: 'fern',
    workspaceId: MAIN_WORKSPACE_ID,
    outputRoot: { win: 'E:\\out', wsl: '/mnt/e/out' },
    createdAt: '2026-10-16T11:00:00.000Z',
  });
  return { list: makeListTurns({ feed, projects }), calls, projects };
};

describe('turns.list use case', () => {
  it('summarizes the request as sent, with the job count, frames and jobs', async () => {
    const { list } = listOf(
      [
        entry(
          turn({
            negative: 'blur',
            profile: 'detail',
            aspect: '4:5',
          }),
        ),
      ],
      '7',
    );

    const page = await list({ projectId: 'prj_aaaaaaaaaa' });

    expect(page).toEqual({
      items: [
        {
          turn: {
            id: 'trn_aaaaaaaaaa',
            kind: 'generate',
            author: 'agent:fern',
            createdAt: '2026-10-16T12:00:00.000Z',
            prompt: 'fur coat',
            negative: 'blur',
            profile: 'detail',
            model: 'stub',
            mode: 'pattern',
            aspect: '4:5',
            count: 2,
          },
          frames: [FRAME],
          notes: [],
          jobs: [
            {
              id: 'job_0000000000',
              state: 'running',
              progress: { phase: 'running', step: 2, steps: 6 },
            },
          ],
        },
      ],
      nextCursor: '7',
    });
  });

  it('leaves out an empty negative and an unset aspect; profile defaults to standard', async () => {
    const { list } = listOf([entry(turn({ negative: '' }, 0))]);

    const { items } = await list({ projectId: 'prj_aaaaaaaaaa' });

    expect(items[0] !== undefined && 'turn' in items[0] && items[0].turn).toEqual({
      id: 'trn_aaaaaaaaaa',
      kind: 'generate',
      author: 'agent:fern',
      createdAt: '2026-10-16T12:00:00.000Z',
      prompt: 'fur coat',
      profile: 'standard',
      model: 'stub',
      mode: 'pattern',
      count: 0,
    });
  });

  it('summarizes the notes of a group and a standalone note', async () => {
    const note = (id: NoteTurn['id'], over: Partial<NoteTurn> = {}): NoteTurn => ({
      kind: 'note',
      id,
      projectId: 'prj_aaaaaaaaaa',
      threadId: 'thr_aaaaaaaaaa',
      author: 'agent:claude',
      message: 'three variants',
      createdAt: '2026-10-16T12:05:00.000Z',
      ...over,
    });
    const attached = { turn: note('trn_bbbbbbbbbb', { frameIds: [FRAME.id] }), frames: [FRAME] };
    const alone = { turn: note('trn_cccccccccc'), frames: [] };
    const { list } = listOf([
      { ...entry(turn()), notes: [attached] },
      { kind: 'note', note: alone },
    ]);

    const { items } = await list({ projectId: 'prj_aaaaaaaaaa' });

    expect(items[0]).toMatchObject({
      notes: [
        {
          id: 'trn_bbbbbbbbbb',
          author: 'agent:claude',
          createdAt: '2026-10-16T12:05:00.000Z',
          message: 'three variants',
          frames: [FRAME],
        },
      ],
    });
    expect(items[1]).toEqual({
      kind: 'note',
      note: {
        id: 'trn_cccccccccc',
        author: 'agent:claude',
        createdAt: '2026-10-16T12:05:00.000Z',
        message: 'three variants',
        frames: [],
      },
    });
  });

  it('passes the filter to the feed untouched', async () => {
    const { list, calls } = listOf([]);
    const input = {
      projectId: 'prj_aaaaaaaaaa',
      threadId: 'thr_aaaaaaaaaa',
      author: 'agent',
      cursor: '5',
      limit: 10,
    } as const;

    expect(await list(input)).toEqual({ items: [], nextCursor: null });
    expect(calls).toEqual([input]);
  });
});

describe('turns.list for uploads', () => {
  const frame = (id: `frm_${string}`, status: 'active' | 'trashed' = 'active') => ({
    ...FRAME,
    id,
    status,
  });
  const upload = (frames: ReturnType<typeof frame>[]): TurnFeedItem => ({
    kind: 'import',
    turn: {
      kind: 'import',
      id: 'trn_bbbbbbbbbb',
      projectId: 'prj_aaaaaaaaaa',
      threadId: 'thr_aaaaaaaaaa',
      author: 'user',
      createdAt: '2026-10-18T09:00:00.000Z',
    },
    frames,
  });

  it('turns an import turn into an item with an upload summary and its frames; count = the active ones', async () => {
    const { list } = listOf([
      upload([frame('frm_0000000001'), frame('frm_0000000002', 'trashed')]),
    ]);

    const { items } = await list({ projectId: 'prj_aaaaaaaaaa' });

    expect(items).toEqual([
      {
        kind: 'import',
        upload: {
          id: 'trn_bbbbbbbbbb',
          kind: 'import',
          author: 'user',
          createdAt: '2026-10-18T09:00:00.000Z',
          count: 1,
        },
        frames: [frame('frm_0000000001'), frame('frm_0000000002', 'trashed')],
      },
    ]);
    expect(items[0]).not.toHaveProperty('turn');
  });

  it('leaves out an upload whose frames are all trashed, and one with no frame', async () => {
    const { list } = listOf([
      upload([frame('frm_0000000001', 'trashed')]),
      upload([]),
      entry(turn()),
    ]);

    const { items } = await list({ projectId: 'prj_aaaaaaaaaa' });

    expect(items).toHaveLength(1);
    expect(items[0]).toHaveProperty('turn');
  });

  it('is NOT_FOUND for a project that is gone, not an empty page', async () => {
    const { list, calls, projects } = listOf([entry(turn())]);
    projects.close('prj_aaaaaaaaaa');

    await expect(list({ projectId: 'prj_aaaaaaaaaa' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      details: { id: 'prj_aaaaaaaaaa' },
    });
    await expect(list({ projectId: 'prj_zzzzzzzzzz' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(calls).toEqual([]);
  });
});
