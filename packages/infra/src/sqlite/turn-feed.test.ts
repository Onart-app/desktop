import { describe, expect, it } from 'vitest';

import {
  AT,
  database,
  generate,
  generated,
  insertFrame,
  insertJobs,
  jobId,
  turnId,
  useFeedDatabase,
} from './turn-feed-fixture.ts';
import { makeSqliteTurnFeed } from './turn-feed.ts';
import { makeSqliteTurns } from './turn-repository.ts';

import type { Turn } from '@onart/contracts';

useFeedDatabase();

describe('makeSqliteTurnFeed', () => {
  it('lists generate turns newest first with their frames and jobs; a note about no turn stands in its place', () => {
    const turns = makeSqliteTurns(database.db);
    turns.insert(generate(1));
    turns.insert({
      kind: 'note',
      id: turnId(2),
      projectId: 'prj_aaaaaaaaaa',
      threadId: 'thr_aaaaaaaaaa',
      author: 'user',
      message: 'hm',
      createdAt: AT,
    });
    turns.insert(generate(3));
    insertJobs(1);
    insertJobs(3);
    insertFrame(1, 1);
    insertFrame(1, 2, 'trashed');

    const page = makeSqliteTurnFeed(database.db).page({ projectId: 'prj_aaaaaaaaaa' });

    expect(page.nextCursor).toBeNull();
    const [newest, oldest] = generated(page);
    expect(page.items.map((item) => (item.kind === 'note' ? 'note' : item.turn.id))).toEqual([
      turnId(3),
      'note',
      turnId(1),
    ]);
    expect(newest?.frames).toEqual([]);
    expect(oldest?.frames).toEqual([
      {
        id: 'frm_0000000011',
        status: 'active',
        comment: null,
        width: 512,
        height: 640,
        mode: 'pattern',
      },
      {
        id: 'frm_0000000012',
        status: 'trashed',
        comment: null,
        width: 512,
        height: 640,
        mode: 'pattern',
      },
    ]);
    expect(oldest?.jobs).toEqual([
      { id: jobId(1, 1), state: 'done' },
      { id: jobId(1, 2), state: 'running', progress: { phase: 'running', step: 1, steps: 6 } },
    ]);
  });

  it('pages by cursor without gaps or repeats and ends with a null cursor', () => {
    const turns = makeSqliteTurns(database.db);
    for (const n of [1, 2, 3, 4, 5]) {
      turns.insert(generate(n));
    }
    const feed = makeSqliteTurnFeed(database.db);

    const first = feed.page({ projectId: 'prj_aaaaaaaaaa', limit: 2 });
    const second = feed.page({
      projectId: 'prj_aaaaaaaaaa',
      limit: 2,
      cursor: first.nextCursor ?? '',
    });
    const third = feed.page({
      projectId: 'prj_aaaaaaaaaa',
      limit: 2,
      cursor: second.nextCursor ?? '',
    });

    const ids = [first, second, third].map((page) => generated(page).map((item) => item.turn.id));
    expect(ids).toEqual([[turnId(5), turnId(4)], [turnId(3), turnId(2)], [turnId(1)]]);
    expect(first.nextCursor).not.toBeNull();
    expect(third.nextCursor).toBeNull();
  });

  it('filters by project and thread, and refuses a cursor it did not issue', () => {
    const turns = makeSqliteTurns(database.db);
    turns.insert(generate(1));
    turns.insert(generate(2, { threadId: 'thr_cccccccccc' }));
    turns.insert(generate(3, { projectId: 'prj_bbbbbbbbbb', threadId: 'thr_bbbbbbbbbb' }));
    const feed = makeSqliteTurnFeed(database.db);

    const ofProject = feed.page({ projectId: 'prj_aaaaaaaaaa' });
    const ofThread = feed.page({ projectId: 'prj_aaaaaaaaaa', threadId: 'thr_cccccccccc' });

    expect(generated(ofProject).map((item) => item.turn.id)).toEqual([turnId(2), turnId(1)]);
    expect(generated(ofThread).map((item) => item.turn.id)).toEqual([turnId(2)]);
    expect(() => feed.page({ projectId: 'prj_aaaaaaaaaa', cursor: 'abc' })).toThrow(
      expect.objectContaining({ code: 'INVALID_INPUT' }) as Error,
    );
  });

  it('runs a fixed number of queries for a page, not one per turn', () => {
    const turns = makeSqliteTurns(database.db);
    for (const n of [1, 2, 3, 4]) {
      turns.insert(generate(n));
      insertJobs(n);
    }
    const sql: string[] = [];
    const real = database.db.prepare.bind(database.db);
    database.db.prepare = (text: string) => {
      sql.push(text);
      return real(text);
    };

    makeSqliteTurnFeed(database.db).page({ projectId: 'prj_aaaaaaaaaa' });

    expect(sql).toHaveLength(4);
    expect(sql.map((text) => /FROM (\w+)/.exec(text)?.[1])).toEqual([
      'turns',
      'jobs',
      'frames',
      'turns',
    ]);
  });

  it('marks a frame that can hold transparency and no other', () => {
    makeSqliteTurns(database.db).insert(generate(1));
    insertJobs(1);
    insertFrame(1, 1);
    insertFrame(1, 2);
    database.db
      .prepare(
        "UPDATE frames SET data = json_set(data, '$.transparent', json('true')) WHERE id = ?",
      )
      .run('frm_0000000012');

    const item = generated(
      makeSqliteTurnFeed(database.db).page({ projectId: 'prj_aaaaaaaaaa' }),
    )[0];

    expect(item?.frames.map((frame) => frame.transparent)).toEqual([undefined, true]);
  });

  it('lists the older frame of a cache hit under the turn that asked for it when its own turn is off the page', () => {
    const turns = makeSqliteTurns(database.db);
    turns.insert(generate(1));
    turns.insert(generate(2));
    insertJobs(1);
    insertFrame(1, 1);
    insertJobs(2);
    database.db
      .prepare("UPDATE jobs SET frame_id = 'frm_0000000011' WHERE id = ?")
      .run(jobId(1, 1));
    database.db
      .prepare("UPDATE jobs SET state = 'cached', frame_id = 'frm_0000000011' WHERE id = ?")
      .run(jobId(2, 1));
    const sql: string[] = [];
    const real = database.db.prepare.bind(database.db);
    database.db.prepare = (text: string) => {
      sql.push(text);
      return real(text);
    };

    const feed = makeSqliteTurnFeed(database.db);

    const items = generated(feed.page({ projectId: 'prj_aaaaaaaaaa', limit: 1 }));

    expect(items.map((item) => item.turn.id)).toEqual([turnId(2)]);
    expect(items[0]?.frames.map((frame) => frame.id)).toEqual(['frm_0000000011']);
    expect(items[0]?.jobs[0]).toMatchObject({ state: 'cached', frameId: 'frm_0000000011' });
    expect(sql).toHaveLength(4);
    // with the turn that made it on the page too, the frame stands there alone
    const both = generated(feed.page({ projectId: 'prj_aaaaaaaaaa' }));
    expect(both.map((item) => item.frames.map((frame) => frame.id))).toEqual([
      [],
      ['frm_0000000011'],
    ]);
  });
});

describe('makeSqliteTurnFeed notes and the author filter', () => {
  const note = (n: number, over: Record<string, unknown> = {}): Turn => ({
    kind: 'note',
    id: turnId(n),
    projectId: 'prj_aaaaaaaaaa',
    threadId: 'thr_aaaaaaaaaa',
    author: 'agent:claude',
    message: `note ${String(n)}`,
    createdAt: AT,
    ...over,
  });

  const setup = () => {
    const turns = makeSqliteTurns(database.db);
    turns.insert(generate(1));
    turns.insert(generate(2, { author: 'agent:claude' }));
    insertFrame(2, 1);
    insertFrame(2, 2);
    database.db.prepare("UPDATE frames SET comment = 'warmer' WHERE id = 'frm_0000000022'").run();
    // About turn 2, naming two frames and one that does not exist; one about nothing; one by the user.
    turns.insert(
      note(3, {
        aboutTurnId: turnId(2),
        frameIds: ['frm_0000000022', 'frm_0000000099', 'frm_0000000021'],
      }),
    );
    turns.insert(note(4));
    turns.insert(note(5, { author: 'user', aboutTurnId: turnId(1) }));
    return makeSqliteTurnFeed(database.db);
  };

  it('attaches a note to the group it is about, with the frames it names in its order', () => {
    const page = setup().page({ projectId: 'prj_aaaaaaaaaa' });

    const group = generated(page).find((item) => item.turn.id === turnId(2));
    expect(group?.notes).toHaveLength(1);
    expect(group?.notes[0]?.turn).toMatchObject({
      id: turnId(3),
      aboutTurnId: turnId(2),
      frameIds: ['frm_0000000022', 'frm_0000000099', 'frm_0000000021'],
    });
    expect(group?.notes[0]?.frames.map((frame) => [frame.id, frame.comment])).toEqual([
      ['frm_0000000022', 'warmer'],
      ['frm_0000000021', null],
    ]);
    expect(generated(page).find((item) => item.turn.id === turnId(1))?.notes).toHaveLength(1);
  });

  it("keeps only the user's turns and notes for author user", () => {
    const page = setup().page({ projectId: 'prj_aaaaaaaaaa', author: 'user' });

    expect(page.items.map((item) => (item.kind === 'note' ? 'note' : item.turn.id))).toEqual([
      turnId(1),
    ]);
    expect(generated(page)[0]?.notes.map((one) => one.turn.id)).toEqual([turnId(5)]);
  });

  it("shows an agent's note about a user turn as its own item when the filter drops that turn", () => {
    const feed = setup();
    makeSqliteTurns(database.db).insert(note(6, { aboutTurnId: turnId(1) }));

    const agent = feed.page({ projectId: 'prj_aaaaaaaaaa', author: 'agent' });
    const all = feed.page({ projectId: 'prj_aaaaaaaaaa' });

    expect(
      agent.items.map((item) => (item.kind === 'note' ? item.note.turn.id : item.turn.id)),
    ).toContain(turnId(6));
    expect(all.items.filter((item) => item.kind === 'note')).toHaveLength(1);
    expect(generated(all).find((item) => item.turn.id === turnId(1))?.notes).toHaveLength(2);
  });

  it('shows a note about a turn of another thread in its own thread only, once', () => {
    const feed = setup();
    makeSqliteTurns(database.db).insert(
      note(7, { threadId: 'thr_cccccccccc', aboutTurnId: turnId(2) }),
    );

    const own = feed.page({ projectId: 'prj_aaaaaaaaaa', threadId: 'thr_cccccccccc' });
    const turnsThread = feed.page({ projectId: 'prj_aaaaaaaaaa', threadId: 'thr_aaaaaaaaaa' });
    const both = feed.page({ projectId: 'prj_aaaaaaaaaa' });

    expect(
      own.items.map((item) => (item.kind === 'note' ? item.note.turn.id : item.turn.id)),
    ).toContain(turnId(7));
    expect(JSON.stringify(turnsThread.items)).not.toContain(turnId(7));
    expect(JSON.stringify(both.items).split(turnId(7))).toHaveLength(2);
  });
});
