import { describe, expect, it } from 'vitest';

import { isGenerateItem } from '../../entities/frame/index.ts';
import { fakeFrame, fakeId, fakeJob } from '../../testing/fake-gallery.ts';
import { badgeOfMode, buildSections, frameOrder } from './sections.ts';

import type { SectionsInput } from './sections.ts';
import type { TurnListItem, VoteFilter } from '@onart/contracts';

const TRN_A = fakeId('trn', 11);

const build = (input: SectionsInput) => buildSections(input);
const TRN_B = fakeId('trn', 12);
const TRN_Z = fakeId('trn', 13);

const turnItem = (
  id: string,
  frames: { id: string; vote?: 'like' | 'dislike'; status?: string }[],
  jobs: { id: string; state: string }[] = [],
): TurnListItem =>
  ({
    turn: {
      id,
      kind: 'generate',
      author: 'user',
      createdAt: '2026-10-17T10:00:00.000Z',
      prompt: `prompt of ${id}`,
      profile: 'standard',
      model: 'stub',
      mode: 'txt2img',
      count: frames.length,
    },
    frames: frames.map((f) => ({
      id: f.id,
      status: f.status ?? 'active',
      ...(f.vote === undefined ? {} : { vote: f.vote }),
      comment: null,
      width: 100,
      height: 50,
    })),
    jobs,
    notes: [],
  }) as unknown as TurnListItem;

describe('badgeOfMode', () => {
  it('names an upscale child by its long side and a cutout by its icon then its size, in whole 1024s as «1K», «2K», and nothing else', () => {
    expect(badgeOfMode('upscale-2048')).toEqual({ cutout: false, size: '2K' });
    expect(badgeOfMode('upscale', { width: 4096, height: 3072 })).toEqual({
      cutout: false,
      size: '4K',
    });
    expect(badgeOfMode('upscale', { width: 3000, height: 2000 })).toEqual({
      cutout: false,
      size: '3000',
    });
    expect(badgeOfMode('cutout', { width: 1024, height: 1536 })).toEqual({
      cutout: true,
      size: '1536',
    });
    expect(badgeOfMode('cutout', { width: 1024, height: 1024 })).toEqual({
      cutout: true,
      size: '1K',
    });
    // no size is known: the icon alone
    expect(badgeOfMode('cutout')).toEqual({ cutout: true, size: null });
    expect(badgeOfMode('txt2img')).toBeNull();
  });

  it('puts the badge on the plain gallery frames of a procedure, and on a group frame only when its summary names the mode', () => {
    const child = fakeFrame({ mode: 'upscale-2048', parentId: fakeId('frm', 99) });
    const plain = build({
      frames: [child, fakeFrame()],
      turns: [],
      jobs: [],
      grouped: false,
      vote: 'not-dislike',
    });
    expect(plain[0]?.entries.map((e) => (e.kind === 'frame' ? e.badge : 'pending'))).toEqual([
      { cutout: false, size: '2K' },
      null,
    ]);
  });
});

describe('buildSections', () => {
  it('lists the pending tiles, then the frames, in one section', () => {
    const a = fakeFrame();
    const b = fakeFrame({ vote: 'like' });
    const job = fakeJob({ state: 'running' });
    const [only, ...none] = build({
      frames: [a, b, a],
      turns: [],
      jobs: [job],
      grouped: false,
      vote: 'not-dislike',
    });
    expect(none).toEqual([]);
    expect(only?.entries.map((e) => e.kind)).toEqual(['pending', 'frame', 'frame']);
    expect(only?.entries[2]).toMatchObject({ id: b.id, vote: 'like' });
  });

  it('stands a request’s own card as its pending tile until a frame of it lands, then as work on that frame’s tile', () => {
    const card = fakeId('crd', 21);
    const job = fakeJob({ state: 'running', cardId: card, batch: true });
    const waiting = fakeJob({ cardId: card, batch: true });
    const none = build({ frames: [], turns: [], jobs: [job, waiting], grouped: false });
    expect(none[0]?.entries).toMatchObject([
      { kind: 'pending', id: job.id, cardId: card, more: 1 },
    ]);

    const main = fakeFrame({ cardId: card });
    const landed = build({ frames: [main], turns: [], jobs: [waiting], grouped: false });
    expect(landed[0]?.entries).toMatchObject([
      { kind: 'frame', id: main.id, work: { id: waiting.id } },
    ]);
  });

  it('is empty when there is nothing', () => {
    expect(
      build({
        frames: [],
        turns: [],
        jobs: [],
        grouped: false,
        vote: 'not-dislike',
      }),
    ).toEqual([]);
  });

  it('keeps one entry object per frame while the frame stays the same', () => {
    const a = fakeFrame();
    const input = {
      frames: [a],
      turns: [],
      jobs: [],
      grouped: false,
      vote: 'not-dislike' as const,
    };
    expect(build(input)[0]?.entries[0]).toBe(build(input)[0]?.entries[0]);
  });

  it('groups by request, with the request`s pending tiles first', () => {
    const turns = [
      turnItem(TRN_A, [{ id: 'frm_1' }, { id: 'frm_2' }]),
      turnItem(TRN_B, [{ id: 'frm_3' }]),
    ];
    const job = fakeJob({ turnId: TRN_A, state: 'queued' });
    const stray = fakeJob({ turnId: TRN_Z, state: 'queued' });
    const sections = build({
      frames: [],
      turns,
      jobs: [job, stray],
      grouped: true,
      vote: 'not-dislike',
    });
    expect(sections.map((s) => s.key)).toEqual([TRN_A, TRN_B]);
    expect(sections[0]?.turn?.prompt).toBe(`prompt of ${TRN_A}`);
    expect(sections[0]?.entries.map((e) => e.kind)).toEqual(['pending', 'frame', 'frame']);
    // newest first, as in the plain gallery (turns.list lists a request's frames oldest first)
    expect(sections[0]?.entries.slice(1).map((e) => (e.kind === 'frame' ? e.id : e.kind))).toEqual([
      'frm_2',
      'frm_1',
    ]);
  });

  describe('a job whose request is on a page not loaded yet', () => {
    const older = '2026-10-10T08:00:00.000Z';
    const input = (jobs: SectionsInput['jobs'], turns: TurnListItem[]): SectionsInput => ({
      frames: [],
      turns,
      jobs,
      grouped: true,
      vote: 'not-dislike',
    });

    it('stands in a group of its own after the loaded groups, and says its author and prompt', () => {
      const running = fakeJob({
        turnId: TRN_Z,
        state: 'running',
        createdAt: older,
        author: 'agent:claude',
        prompt: 'a calm sea',
      });
      const sections = build(input([running], [turnItem(TRN_A, [{ id: 'frm_1' }])]));
      expect(sections.map((s) => s.key)).toEqual([TRN_A, TRN_Z]);
      expect(sections[1]?.turn).toMatchObject({ author: 'agent:claude', prompt: 'a calm sea' });
      expect(sections[1]?.entries.map((e) => e.kind)).toEqual(['pending']);
    });

    it('is one group with the real one once its page is loaded', () => {
      const running = fakeJob({ turnId: TRN_B, state: 'running', createdAt: older });
      const sections = build(
        input([running], [turnItem(TRN_A, [{ id: 'frm_1' }]), turnItem(TRN_B, [{ id: 'frm_2' }])]),
      );
      expect(sections.map((s) => s.key)).toEqual([TRN_A, TRN_B]);
      expect(sections[1]?.turn?.prompt).toBe(`prompt of ${TRN_B}`);
      expect(sections[1]?.entries.map((e) => e.kind)).toEqual(['pending', 'frame']);
    });

    it('draws a procedure’s job on a card beyond the loaded turns in a group of the card, and gives way to its tile once the card is loaded', () => {
      const old = fakeId('frm', 40);
      const upscale = fakeJob({
        turnId: TRN_Z,
        state: 'running',
        createdAt: '2026-10-20T08:00:00.000Z',
        mode: 'upscale-2048',
        cardId: old,
      });
      const beyond = build(input([upscale], [turnItem(TRN_A, [{ id: 'frm_1' }])]));
      expect(beyond.map((s) => s.key)).toEqual([TRN_A, `card:${old}`]);
      expect(beyond[1]?.entries.map((e) => e.kind)).toEqual(['pending']);

      const loaded = build(
        input([upscale], [turnItem(TRN_A, [{ id: 'frm_1' }]), turnItem(TRN_B, [{ id: old }])]),
      );
      expect(loaded.map((s) => s.key)).toEqual([TRN_A, TRN_B]);
      expect(loaded.flatMap((s) => s.entries).filter((e) => e.kind === 'pending')).toHaveLength(0);
      expect(loaded[1]?.entries.map((e) => e.kind === 'frame' && e.work?.id)).toEqual([upscale.id]);
    });
  });

  it('counts the frames of a turn that has no jobs (the twin turn of frames moved in), never «×0»', () => {
    const twin = turnItem(TRN_A, [{ id: 'frm_1' }, { id: 'frm_2' }]);
    if (!isGenerateItem(twin)) {
      throw new Error('a generation turn');
    }
    twin.turn.count = 0;
    const asked = turnItem(TRN_B, [{ id: 'frm_3' }]);
    if (!isGenerateItem(asked)) {
      throw new Error('a generation turn');
    }
    asked.turn.count = 4;
    const sections = build({
      frames: [],
      turns: [twin, asked],
      jobs: [],
      grouped: true,
      vote: 'not-dislike',
    });
    expect(sections.map((s) => s.turn?.count)).toEqual([2, 4]);
  });

  it('filters liked frames in groups, drops trashed ones and leaves out an empty group', () => {
    const turns = [
      turnItem(TRN_A, [{ id: 'frm_1', vote: 'like' }, { id: 'frm_2' }]),
      turnItem(TRN_B, [{ id: 'frm_3' }, { id: 'frm_4', status: 'trashed', vote: 'like' }]),
    ];
    const sections = build({
      frames: [],
      turns,
      jobs: [],
      grouped: true,
      vote: 'like',
    });
    expect(sections).toHaveLength(1);
    expect(sections[0]?.entries.map((e) => (e.kind === 'frame' ? e.id : ''))).toEqual(['frm_1']);
  });

  it('lists the frames of a group by any set of the vote buckets', () => {
    const turns = [
      turnItem(TRN_A, [
        { id: 'frm_1', vote: 'dislike' },
        { id: 'frm_2' },
        { id: 'frm_3', vote: 'like' },
      ]),
    ];
    const ids = (vote: VoteFilter) =>
      build({ frames: [], turns, jobs: [], grouped: true, vote })[0]?.entries.map((e) =>
        e.kind === 'frame' ? e.id : '',
      );
    expect(ids('not-dislike')).toEqual(['frm_3', 'frm_2']);
    expect(ids('dislike')).toEqual(['frm_1']);
    expect(ids('unvoted')).toEqual(['frm_2']);
    expect(ids('like')).toEqual(['frm_3']);
    expect(ids('not-like')).toEqual(['frm_2', 'frm_1']);
    expect(ids('voted')).toEqual(['frm_3', 'frm_1']);
  });

  it('puts each finished frame next to its stack, and the last one in the stack place, plain and grouped', () => {
    const jobs = [1, 2, 3, 4].map(() => fakeJob({ turnId: TRN_A }));
    const ids = jobs.map((job) => job.id);
    const older = fakeFrame();
    const madeBy = new Map(jobs.map((job) => [job.id, fakeFrame({ turnId: TRN_A })]));
    // the turn jobs share a time; the studio runs them in the order of the request: 1, 2, 3, 4
    const states = (done: number) =>
      jobs.slice(done).map((job, index) => ({ ...job, state: index === 0 ? 'running' : 'queued' }));
    const madeFrames = (done: number) => ids.slice(0, done).map((id) => madeBy.get(id) ?? older);
    const look = (done: number, grouped: boolean): string[] => {
      const frames = madeFrames(done);
      const turn = turnItem(
        TRN_A,
        frames.map((f) => ({ id: f.id })),
        ids.map((id) => ({ id, state: 'queued' })),
      );
      const sections = build({
        frames: [...frames].reverse().concat(older),
        turns: [turn],
        jobs: states(done) as typeof jobs,
        grouped,
        vote: 'not-dislike',
      });
      return (sections[0]?.entries ?? []).map((e) =>
        e.kind === 'pending' ? `stack +${String(e.more)}` : 'frame',
      );
    };

    for (const grouped of [false, true]) {
      // the plain gallery also lists the older frame after the turn one
      const tail = (frames: number): string[] =>
        Array<string>(frames + (grouped ? 0 : 1)).fill('frame');
      // one stack in front, then the finished frames (newest first): a done frame takes no other tile
      expect(look(0, grouped)).toEqual(['stack +3', ...tail(0)]);
      expect(look(1, grouped)).toEqual(['stack +2', ...tail(1)]);
      expect(look(3, grouped)).toEqual(['stack +0', ...tail(3)]);
      // the last frame leaves the stack as an ordinary tile
      expect(look(4, grouped)).toEqual(tail(4));
    }
  });
});

describe('frameOrder', () => {
  it('lists each finished frame once, in display order, without the pending tiles', () => {
    const a = fakeFrame();
    const b = fakeFrame();
    const sections = build({
      frames: [a, b],
      turns: [],
      jobs: [fakeJob({ state: 'running' })],
      grouped: false,
      vote: 'not-dislike',
    });
    expect(frameOrder(sections)).toEqual([a.id, b.id]);
  });
});

describe('buildSections with comments and notes', () => {
  const noteOf = (id: string, author = 'agent:claude') => ({
    id,
    author,
    createdAt: '2026-10-17T10:00:00.000Z',
    message: `note ${id}`,
    frames: [],
  });
  const withNotes = (id: string, notes: ReturnType<typeof noteOf>[]): TurnListItem => ({
    ...turnItem(id, [{ id: fakeFrame().id }]),
    notes: notes as never,
  });

  it('carries a frame’s comment and whether an agent made it (the plain gallery only)', () => {
    const plain = build({
      frames: [fakeFrame({ comment: 'warmer', author: 'agent:claude' }), fakeFrame()],
      turns: [],
      jobs: [],
      grouped: false,
      vote: 'not-dislike',
    });
    expect(plain[0]?.entries).toMatchObject([
      { comment: 'warmer', agent: true },
      { comment: null, agent: false },
    ]);
  });

  it('carries the comment of a group’s frame and marks no tile as an agent’s', () => {
    const item = turnItem(TRN_A, [{ id: fakeFrame().id }]);
    const frame = item.frames[0];
    const sections = build({
      frames: [],
      turns: [{ ...item, frames: [{ ...frame, comment: 'in a group' } as never] }],
      jobs: [],
      grouped: true,
      vote: 'not-dislike',
    });
    expect(sections[0]?.entries[0]).toMatchObject({ comment: 'in a group', agent: false });
  });

  it('puts a turn’s notes in its section and a note about no turn in a section of its own', () => {
    const lone = noteOf('trn_alone');
    const sections = build({
      frames: [],
      turns: [{ kind: 'note', note: lone } as never, withNotes(TRN_A, [noteOf('trn_n1')])],
      jobs: [],
      grouped: true,
      vote: 'not-dislike',
    });
    expect(sections.map((section) => section.key)).toEqual(['trn_alone', TRN_A]);
    expect(sections[0]).toMatchObject({ entries: [], notes: [lone] });
    expect(sections[0]?.turn).toBeUndefined();
    expect(sections[1]?.notes.map((note) => note.id)).toEqual(['trn_n1']);
  });

  it('keeps a group that has notes but no visible frame, and drops one with neither', () => {
    const trashed = {
      ...turnItem(TRN_A, [{ id: fakeFrame().id, status: 'trashed' }]),
      notes: [noteOf('trn_n')],
    } as TurnListItem;
    const bare = turnItem(TRN_B, [{ id: fakeFrame().id, status: 'trashed' }]);
    const sections = build({
      frames: [],
      turns: [trashed, { ...bare, notes: [] }],
      jobs: [],
      grouped: true,
      vote: 'not-dislike',
    });
    expect(sections.map((section) => section.key)).toEqual([TRN_A]);
  });

  it('shows no notes in the plain gallery, nor under «Лише вибрані»', () => {
    const turns = [withNotes(TRN_A, [noteOf('trn_n')])];
    const frame = fakeFrame();
    const plain = build({
      frames: [frame],
      turns,
      jobs: [],
      grouped: false,
      vote: 'not-dislike',
    });
    expect(plain[0]?.notes).toEqual([]);
    const liked = build({
      frames: [],
      turns: [{ kind: 'note', note: noteOf('trn_alone') } as never, ...turns],
      jobs: [],
      grouped: true,
      vote: 'like',
    });
    expect(liked.flatMap((section) => section.notes)).toEqual([]);
  });
});
