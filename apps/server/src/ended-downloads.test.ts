/**
 * The finished parts of a failed split download in `models.endedDownloads` and `models.deleteLeftover`, over fakes of the catalogs: the set's row
 * goes while any part of the set is queued or downloading, and comes back when none is; its delete is refused while one is.
 */
import { describe, expect, it } from 'vitest';

import { buildEndedDownloads } from './ended-downloads.ts';

import type { ActiveDownload, DownloadLeftover } from '@onart/contracts';

const REPO = 'acme/chat-GGUF';
const SET = {
  catalog: 'llm',
  repo: REPO,
  path: 'chat-Q4-00001-of-00003.gguf',
  set: true,
} as const;
const ROW: DownloadLeftover = { ...SET, name: 'chat-Q4', received: 220, parts: 2, of: 3 };

/** A part of the set as the chain holds it. */
const queued = (path: string): ActiveDownload => ({
  catalog: 'llm',
  repo: REPO,
  path,
  name: path,
  state: 'queued',
  received: 0,
  total: 100,
  percent: 0,
  run: { received: 0, total: 100, percent: 0 },
});

/** The ended-downloads routes over a catalog that answers the set's row and records the deletes it was asked for. */
const setup = () => {
  const chain: ActiveDownload[] = [];
  const removed: unknown[] = [];
  const routes = buildEndedDownloads({
    bus: { subscribe: () => () => undefined },
    modelFiles: {
      modelName: () => undefined,
      leftovers: {
        list: () => Promise.resolve([ROW]),
        remove: (file) => {
          removed.push(file);
          return Promise.resolve(220);
        },
      },
    },
    loraHub: { titleOf: () => Promise.resolve(undefined), modelNameOf: () => undefined },
    helperHub: {
      titleOf: () => Promise.resolve(undefined),
      leftovers: { list: () => Promise.resolve([]), remove: () => Promise.resolve(0) },
    },
    active: () => chain,
  });
  return { chain, removed, routes };
};

describe('the finished parts of a split download', () => {
  it('leave the list while any part of the set is queued or downloading, and come back when none is', async () => {
    const { chain, routes } = setup();
    expect((await routes.list()).leftovers).toEqual([ROW]);

    chain.push(queued('chat-Q4-00002-of-00003.gguf'));
    expect((await routes.list()).leftovers).toEqual([]);

    chain.length = 0;
    chain.push(queued('other-Q4-00002-of-00003.gguf'));
    expect((await routes.list()).leftovers).toEqual([ROW]);
  });

  it('are not deleted while a part of the set is on the chain, and go on a press when none is', async () => {
    const { chain, removed, routes } = setup();
    chain.push(queued('chat-Q4-00003-of-00003.gguf'));

    await expect(routes.deleteLeftover(SET)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'downloading' },
    });
    expect(removed).toEqual([]);

    chain.length = 0;
    expect(await routes.deleteLeftover(SET)).toEqual({ freedBytes: 220 });
    expect(removed).toEqual([SET]);
  });
});
