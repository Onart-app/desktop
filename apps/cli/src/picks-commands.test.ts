import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { waitFor } from '@onart/contracts/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  appError,
  eventStream,
  fakeStudio,
  gen,
  inputsOf,
  stopFakeStudio,
  studioRoutes,
} from './testing/fake-studio.ts';
import { PROJECT, THREAD } from './testing/fixtures.ts';

import type { FakeEventStream } from './testing/fake-studio.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cli-picks-'));
});
afterEach(async () => {
  await stopFakeStudio();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const AT = '2026-10-17T09:00:00.000Z';
const PATH = { win: 'E:\\out\\main\\fur_s1.png', wsl: '/mnt/e/out/main/fur_s1.png' };

const pickFrame = (over: Record<string, unknown> = {}) => ({
  id: 'frm_0123456789',
  name: 'fur_s1',
  turnId: 'trn_0123456789',
  vote: 'like',
  status: 'active',
  comment: null,
  path: PATH,
  ...over,
});

const change = (seq: number, author: string, action = 'like') => ({
  seq,
  frameId: 'frm_0123456789',
  threadId: THREAD.id,
  action,
  author,
  at: AT,
  frame: pickFrame(),
});

const listing = (changes: ReturnType<typeof change>[], lastSeq?: number, more = false) => ({
  lastSeq: lastSeq ?? changes.at(-1)?.seq ?? 0,
  more,
  changes,
  current: [pickFrame()],
});

const pickEvent = (seq: number, author: string) => ({
  id: seq,
  type: 'pick.changed',
  at: AT,
  data: {
    seq,
    frameId: 'frm_0123456789',
    threadId: THREAD.id,
    action: 'like',
    author,
    at: AT,
  },
});

describe('onart picks', () => {
  it('prints the picks.list object with both path forms, for the sandbox project and the main thread', async () => {
    const answer = listing([change(1, 'user'), change(2, 'user', 'clear')]);
    const url = await fakeStudio(
      studioRoutes({ '/rpc/projects/list': () => [PROJECT], '/rpc/picks/list': () => answer }),
    );

    const { exitCode, json, stderr } = await gen(['picks', '--project', 'demo'], {
      ONART_URL: url,
    });

    expect(exitCode).toBe(0);
    expect(json).toEqual(answer);
    expect(json).toMatchObject({ current: [{ path: PATH }] });
    expect((json.changes as { frame: { path: unknown } }[]).map((one) => one.frame.path)).toEqual([
      PATH,
      PATH,
    ]);
    expect(inputsOf('/rpc/picks/list')).toEqual([{ projectId: PROJECT.id, thread: 'main' }]);
    expect(stderr).toMatch(/2 change/);
  });

  it('passes --thread, --since and --limit on', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [{ ...PROJECT, slug: 'sandbox' }],
        '/rpc/picks/list': () => listing([], 7),
      }),
    );

    const { exitCode } = await gen(
      ['picks', '--project', 'sandbox', '--thread', 'red-scarf', '--since', '5', '--limit', '20'],
      { ONART_URL: url },
    );

    expect(exitCode).toBe(0);
    expect(inputsOf('/rpc/picks/list')).toEqual([
      { projectId: PROJECT.id, thread: 'red-scarf', sinceSeq: 5, limit: 20 },
    ]);
  });

  it('refuses a bad slug, a negative --since and a limit over 500 before any call', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [{ ...PROJECT, slug: 'sandbox' }],
        '/rpc/picks/list': () => listing([]),
      }),
    );
    for (const argv of [
      ['picks', '--project', 'Bad Slug'],
      ['picks', '--thread', 'A B'],
      ['picks', '--since', '-1'],
      ['picks', '--limit', '0'],
      ['picks', '--limit', '501'],
    ]) {
      const { exitCode, json } = await gen(argv, { ONART_URL: url });
      expect(exitCode, argv.join(' ')).toBe(1);
      expect(json).toHaveProperty('error.code', 'INVALID_INPUT');
    }
    expect(inputsOf('/rpc/picks/list')).toEqual([]);
  });

  it('ends with exit 1 for an unknown thread and an unknown project', async () => {
    const url = await fakeStudio(
      studioRoutes({
        '/rpc/projects/list': () => [{ ...PROJECT, slug: 'sandbox' }],
        '/rpc/picks/list': () => appError('NOT_FOUND', 404, 'No thread "main" in project'),
      }),
    );

    const thread = await gen(['picks', '--project', 'sandbox'], { ONART_URL: url });
    const project = await gen(['picks', '--project', 'nope'], { ONART_URL: url });

    expect(thread.exitCode).toBe(1);
    expect(thread.json).toMatchObject({ error: { code: 'NOT_FOUND' } });
    expect(project.exitCode).toBe(1);
    expect(project.json).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });
});

/** A studio that serves `picks` and the event stream; `changes` is what the journal holds now. */
const watchedStudio = async (
  state: { changes: ReturnType<typeof change>[]; newest?: number },
  extra: Parameters<typeof studioRoutes>[0] = {},
): Promise<{ url: string; stream: FakeEventStream; opensAtFirstList: number[] }> => {
  const opensAtFirstList: number[] = [];
  const stream = eventStream((request, response) => {
    routes(request, response);
  });
  const routes = studioRoutes({
    '/rpc/projects/list': () => [{ ...PROJECT, slug: 'sandbox' }],
    '/rpc/threads/ensure': () => THREAD,
    '/rpc/picks/list': (input) => {
      opensAtFirstList.push(stream.opened());
      const since = (input as { sinceSeq?: number }).sinceSeq ?? 0;
      const newest = state.newest ?? state.changes.at(-1)?.seq ?? 0;
      return {
        ...listing(
          state.changes.filter((one) => one.seq > since),
          since >= newest ? newest : undefined,
        ),
      };
    },
    ...extra,
  });
  return { url: await fakeStudio(stream.handler), stream, opensAtFirstList };
};

describe('onart wait-picks', () => {
  it('opens the event stream before it reads, and returns at once when the user already changed something', async () => {
    const state = { changes: [change(1, 'user'), change(2, 'agent:claude')] };
    const { url, stream, opensAtFirstList } = await watchedStudio(state);

    const { exitCode, json } = await gen(['wait-picks', '--project', 'sandbox', '--since', '0'], {
      ONART_URL: url,
    });

    expect(exitCode).toBe(0);
    expect(json).toMatchObject({ lastSeq: 2, changes: [{ seq: 1 }, { seq: 2 }] });
    expect(opensAtFirstList).toEqual([1]);
    expect(stream.opened()).toBe(1);
    expect(inputsOf('/rpc/picks/list')).toEqual([
      { projectId: PROJECT.id, thread: 'main', sinceSeq: 0 },
    ]);
  });

  it('starts from the current lastSeq without --since and wakes on a user change after it', async () => {
    const state = { changes: [change(1, 'user'), change(2, 'user')] };
    const { url, stream } = await watchedStudio(state);
    const run = gen(['wait-picks', '--project', 'sandbox', '--settle', '0'], { ONART_URL: url });
    await waitFor(() => inputsOf('/rpc/picks/list').length === 1, 'the wait to ask for the picks');
    expect(inputsOf('/rpc/picks/list')[0]).toMatchObject({ sinceSeq: Number.MAX_SAFE_INTEGER });

    state.changes.push(change(3, 'user', 'clear'));
    stream.push(pickEvent(3, 'user'));
    const { exitCode, json } = await run;

    expect(exitCode).toBe(0);
    expect(json).toMatchObject({ changes: [{ seq: 3, action: 'clear' }] });
    expect(inputsOf('/rpc/picks/list')[1]).toMatchObject({ sinceSeq: 2 });
  });

  it("ignores the agent's own changes, and times out with exit 3, WAIT_TIMED_OUT and lastSeq", async () => {
    const state = { changes: [change(1, 'agent:claude')] };
    const { url, stream } = await watchedStudio(state);
    const run = gen(
      [
        'wait-picks',
        '--project',
        'sandbox',
        '--since',
        '0',
        '--wait-timeout',
        '1',
        '--settle',
        '0',
      ],
      {
        ONART_URL: url,
      },
    );
    await waitFor(
      () => stream.opened() === 1 && inputsOf('/rpc/picks/list').length === 1,
      'the wait to ask for the picks and open the stream',
    );
    state.changes.push(change(2, 'agent:claude', 'clear'));
    stream.push(pickEvent(2, 'agent:claude'));

    const { exitCode, json } = await run;

    expect(exitCode).toBe(3);
    expect(json).toMatchObject({
      error: { code: 'WAIT_TIMED_OUT', details: { lastSeq: 1 } },
    });
    // The first read, nothing after: the agent's event never made it read again.
    expect(inputsOf('/rpc/picks/list')).toHaveLength(1);
  });

  it('does not read again for a user change in another thread', async () => {
    const state = { changes: [] as ReturnType<typeof change>[] };
    const { url, stream } = await watchedStudio(state);
    const run = gen(
      [
        'wait-picks',
        '--project',
        'sandbox',
        '--since',
        '0',
        '--wait-timeout',
        '1',
        '--settle',
        '0',
      ],
      {
        ONART_URL: url,
      },
    );
    await waitFor(
      () => stream.opened() === 1 && inputsOf('/rpc/picks/list').length === 1,
      'the wait to ask for the picks and open the stream',
    );
    stream.push({
      ...pickEvent(1, 'user'),
      data: { ...pickEvent(1, 'user').data, threadId: 'thr_zzzzzzzzzz' },
    });

    const { exitCode } = await run;

    expect(exitCode).toBe(3);
    expect(inputsOf('/rpc/picks/list')).toHaveLength(1);
  });

  it("counts the agents' changes too with --by any", async () => {
    const state = { changes: [] as ReturnType<typeof change>[] };
    const { url, stream } = await watchedStudio(state);
    const run = gen(
      ['wait-picks', '--project', 'sandbox', '--since', '0', '--by', 'any', '--settle', '0'],
      {
        ONART_URL: url,
      },
    );
    await waitFor(
      () => stream.opened() === 1 && inputsOf('/rpc/picks/list').length === 1,
      'the wait to ask for the picks and open the stream',
    );

    state.changes.push(change(1, 'agent:fern'));
    stream.push(pickEvent(1, 'agent:fern'));
    const { exitCode, json } = await run;

    expect(exitCode).toBe(0);
    expect(json).toMatchObject({ changes: [{ seq: 1, author: 'agent:fern' }] });
  });

  it('gathers a burst: it waits --settle after the first change and prints everything that arrived', async () => {
    const state = { changes: [] as ReturnType<typeof change>[] };
    const { url, stream } = await watchedStudio(state);
    const run = gen(['wait-picks', '--project', 'sandbox', '--since', '0', '--settle', '400'], {
      ONART_URL: url,
    });
    await waitFor(
      () => stream.opened() === 1 && inputsOf('/rpc/picks/list').length === 1,
      'the wait to ask for the picks and open the stream',
    );

    state.changes.push(change(1, 'user'));
    stream.push(pickEvent(1, 'user'));
    await sleep(100);
    state.changes.push(change(2, 'user', 'clear'), change(3, 'user', 'trash'));
    stream.push(pickEvent(2, 'user'));
    stream.push(pickEvent(3, 'user'));
    const { exitCode, json } = await run;

    expect(exitCode).toBe(0);
    expect(json).toMatchObject({ lastSeq: 3, changes: [{ seq: 1 }, { seq: 2 }, { seq: 3 }] });
    // One read before the change, one after the settle: the burst made one answer, not three.
    expect(inputsOf('/rpc/picks/list')).toHaveLength(2);
  });

  it('reads again at once on stream.reset, without the settle', async () => {
    const state = { changes: [] as ReturnType<typeof change>[] };
    const { url, stream } = await watchedStudio(state);
    const run = gen(['wait-picks', '--project', 'sandbox', '--since', '0', '--settle', '60000'], {
      ONART_URL: url,
    });
    await waitFor(
      () => stream.opened() === 1 && inputsOf('/rpc/picks/list').length === 1,
      'the wait to ask for the picks and open the stream',
    );

    state.changes.push(change(1, 'user'));
    stream.push({
      id: 9,
      type: 'stream.reset',
      at: AT,
      data: { requestedAfter: 1, oldestKept: 5 },
    });
    const { exitCode, json } = await run;

    expect(exitCode).toBe(0);
    expect(json).toMatchObject({ changes: [{ seq: 1 }] });
  });

  it('reopens a dropped stream and reads again, so a change made meanwhile is not lost', async () => {
    const state = { changes: [] as ReturnType<typeof change>[] };
    const { url, stream } = await watchedStudio(state);
    const run = gen(['wait-picks', '--project', 'sandbox', '--since', '0', '--settle', '0'], {
      ONART_URL: url,
    });
    await waitFor(
      () => stream.opened() === 1 && inputsOf('/rpc/picks/list').length === 1,
      'the wait to ask for the picks and open the stream',
    );

    state.changes.push(change(1, 'user'));
    stream.drop();
    const { exitCode, json } = await run;

    expect(exitCode).toBe(0);
    expect(stream.opened()).toBe(2);
    expect(json).toMatchObject({ changes: [{ seq: 1 }] });
  });

  it("pages through a journal of other people's changes until it finds the user's", async () => {
    const pages = [
      listing([change(1, 'agent:claude'), change(2, 'agent:claude')], 2, true),
      listing([change(3, 'user')], 3),
    ];
    const { url } = await watchedStudio(
      { changes: [] },
      { '/rpc/picks/list': (_input, call) => pages[call - 1] },
    );

    const { exitCode, json } = await gen(['wait-picks', '--project', 'sandbox', '--since', '0'], {
      ONART_URL: url,
    });

    expect(exitCode).toBe(0);
    expect(json).toMatchObject({ changes: [{ seq: 3 }] });
    expect(
      inputsOf('/rpc/picks/list').map((input) => (input as { sinceSeq: number }).sinceSeq),
    ).toEqual([0, 2]);
  });

  it('refuses a bad --by, --settle and --wait-timeout before opening the stream', async () => {
    const { url, stream } = await watchedStudio({ changes: [] });
    for (const argv of [
      ['wait-picks', '--by', 'robot'],
      ['wait-picks', '--settle', '-5'],
      ['wait-picks', '--wait-timeout', '0'],
      ['wait-picks', '--project', 'Bad Slug'],
    ]) {
      const { exitCode } = await gen(argv, { ONART_URL: url });
      expect(exitCode, argv.join(' ')).toBe(1);
    }
    expect(stream.opened()).toBe(0);
  });

  it('ends with exit 4 when the studio is not there', async () => {
    const { exitCode, json } = await gen(['wait-picks', '--project', 'sandbox'], {
      ONART_URL: 'http://127.0.0.1:1',
    });

    expect(exitCode).toBe(4);
    expect(json).toMatchObject({ error: { code: 'STUDIO_UNREACHABLE' } });
  });
});
