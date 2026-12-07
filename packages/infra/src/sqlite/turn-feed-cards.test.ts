import { describe, expect, it } from 'vitest';

import {
  database,
  generate,
  generated,
  insertFrame,
  insertJobs,
  jobId,
  useFeedDatabase,
} from './turn-feed-fixture.ts';
import { makeSqliteTurnFeed } from './turn-feed.ts';
import { makeSqliteTurns } from './turn-repository.ts';

useFeedDatabase();

describe('makeSqliteTurnFeed cards', () => {
  /** Turn 1 made frame 11; turn 2 made 21, an edit of it that is now its card's main; turn 3 asks again for frame 11 (a cache hit). */
  const setup = (): ReturnType<typeof makeSqliteTurnFeed> => {
    const turns = makeSqliteTurns(database.db);
    for (const n of [1, 2, 3]) {
      turns.insert(generate(n));
      insertJobs(n);
    }
    insertFrame(1, 1);
    insertFrame(2, 1, 'active', { cardId: 'frm_0000000011' });
    const link = database.db.prepare('UPDATE jobs SET state = ?, frame_id = ? WHERE id = ?');
    link.run('done', 'frm_0000000021', jobId(2, 1));
    link.run('cached', 'frm_0000000011', jobId(3, 1));
    return makeSqliteTurnFeed(database.db);
  };

  it('stands a card once, as its main, under the turn of its oldest row', () => {
    const page = setup().page({ projectId: 'prj_aaaaaaaaaa' });

    const [third, second, first] = generated(page);
    expect(first?.frames).toEqual([
      expect.objectContaining({ id: 'frm_0000000021', versionCount: 2, mode: 'pattern' }),
    ]);
    // a version’s own turn and a hit on a card that already stands on the page show no tile
    expect(second?.frames).toEqual([]);
    expect(third?.frames).toEqual([]);
  });

  it('maps a cache hit to its card’s main when the card’s own turn is off the page', () => {
    const feed = setup();

    const page = feed.page({ projectId: 'prj_aaaaaaaaaa', limit: 2 });

    const [third, second] = generated(page);
    expect(third?.frames.map((frame) => frame.id)).toEqual(['frm_0000000021']);
    // the version’s own turn draws nothing even though its card’s turn is off this page
    expect(second?.frames).toEqual([]);
  });

  it('keeps a card under its oldest row when that row is trashed alone', () => {
    const feed = setup();
    database.db.prepare("UPDATE frames SET status = 'trashed' WHERE id = 'frm_0000000011'").run();

    const first = generated(feed.page({ projectId: 'prj_aaaaaaaaaa' })).at(-1);

    // the badge counts the rows of the tile’s own status: the trashed root is not one of them
    expect(first?.frames).toEqual([
      {
        id: 'frm_0000000021',
        status: 'active',
        comment: null,
        width: 512,
        height: 640,
        mode: 'pattern',
        cardId: 'frm_0000000011',
      },
    ]);
  });
});
