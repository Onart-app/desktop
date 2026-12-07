import { waitFor } from '@onart/contracts/testing';
import { afterEach, describe, expect, it } from 'vitest';

import {
  eventStream,
  fakeStudio,
  inputsOf,
  QUICK_SECOND,
  seen,
  stopFakeStudio,
  studioRoutes,
} from '../testing/fake-studio.ts';
import { PROJECT, THREAD } from '../testing/fixtures.ts';
import { createProgress } from './progress.ts';
import { toToolResult } from './result.ts';
import { testTool } from './testing/tool-context.ts';
import { FEED_FIELDS, runFeed as feed } from './tools/feed.ts';

import type { ProgressUpdate } from './progress.ts';

afterEach(stopFakeStudio);

/** `feed` on the fake studio's project, `sandbox`, unless the call names another. */
const runFeed = (
  input: Omit<Parameters<typeof feed>[0], 'project'> & { project?: string },
  tool: Parameters<typeof feed>[1],
): ReturnType<typeof feed> => feed({ project: 'sandbox', ...input }, tool);

const AT = '2026-10-17T09:00:00.000Z';
const PATH = { win: 'E:\\out\\main\\fur_s1.png', wsl: '/mnt/e/out/main/fur_s1.png' };
const pickFrame = {
  id: 'frm_0123456789' as const,
  name: 'fur_s1',
  turnId: 'trn_0123456789',
  vote: 'like',
  status: 'active',
  comment: null,
  path: PATH,
};
const change = (seq: number, author: string) => ({
  seq,
  frameId: pickFrame.id,
  threadId: THREAD.id,
  action: 'like',
  author,
  at: AT,
  frame: pickFrame,
});
const listing = (changes: ReturnType<typeof change>[], lastSeq?: number) => ({
  lastSeq: lastSeq ?? changes.at(-1)?.seq ?? 0,
  more: false,
  changes,
  current: [pickFrame],
});
const posted = {
  turn: {
    kind: 'note',
    id: 'trn_aaaaaaaaaa',
    projectId: PROJECT.id,
    threadId: THREAD.id,
    author: 'agent:tester',
    message: 'three variants',
    createdAt: AT,
    frameIds: [pickFrame.id],
    aboutTurnId: 'trn_0123456789',
  },
  frames: [pickFrame],
};

/** A studio with the picks journal in `state.changes` and the event stream. */
function studio(state: { changes: ReturnType<typeof change>[] }) {
  const stream = eventStream((request, response) => {
    routes(request, response);
  });
  const routes = studioRoutes({
    '/rpc/projects/list': () => [{ ...PROJECT, slug: 'sandbox' }],
    '/rpc/threads/ensure': () => THREAD,
    '/rpc/picks/list': (input) => {
      const since = (input as { sinceSeq?: number }).sinceSeq ?? 0;
      const newest = state.changes.at(-1)?.seq ?? 0;
      return listing(
        state.changes.filter((one) => one.seq > since),
        since >= newest ? newest : undefined,
      );
    },
    '/rpc/turns/post': () => posted,
  });
  return fakeStudio(stream.handler).then((url) => ({ url, stream }));
}

describe('feed', () => {
  it('reads the picks of the main thread by default', async () => {
    const { url } = await studio({ changes: [change(1, 'user')] });
    const outcome = await runFeed({}, testTool(url).tool);
    expect(outcome).toMatchObject({
      result: { lastSeq: 1, changes: [{ seq: 1 }], current: [{ path: PATH }] },
    });
    expect(inputsOf('/rpc/picks/list')).toEqual([{ projectId: PROJECT.id, thread: 'main' }]);
  });

  it('passes thread, since and limit on', async () => {
    const { url } = await studio({ changes: [] });
    await runFeed({ thread: 'red-scarf', since: 5, limit: 20 }, testTool(url).tool);
    expect(inputsOf('/rpc/picks/list')).toEqual([
      { projectId: PROJECT.id, thread: 'red-scarf', sinceSeq: 5, limit: 20 },
    ]);
  });

  it('wait_picks returns at once when the user already changed something', async () => {
    const { url } = await studio({ changes: [change(1, 'user')] });
    const outcome = await runFeed({ action: 'wait_picks', since: 0 }, testTool(url).tool);
    expect(outcome).toMatchObject({ result: { changes: [{ seq: 1 }] } });
  });

  it('wait_picks that runs out is a success timeout with lastSeq, and reports progress', async () => {
    const { url } = await studio({ changes: [change(1, 'agent:other')] });
    const updates: ProgressUpdate[] = [];
    const progress = createProgress({ send: (update) => void updates.push(update) });
    const outcome = await runFeed(
      { action: 'wait_picks', since: 0, wait_timeout_s: 1, settle_ms: 0 },
      testTool(url, { progress, ...QUICK_SECOND }).tool,
    );
    progress.stop();
    expect(toToolResult(outcome, 'feed')).toMatchObject({
      structuredContent: { status: 'timeout', lastSeq: 1 },
    });
    expect(updates[0]?.message).toContain('since seq 0');
  });

  it('wait_picks wakes on a user change pushed on the stream', async () => {
    const state = { changes: [change(1, 'user')] };
    const { url, stream } = await studio(state);
    const running = runFeed({ action: 'wait_picks', settle_ms: 0 }, testTool(url).tool);
    await waitFor(() => inputsOf('/rpc/picks/list').length === 1, 'the wait to ask for the picks');
    await waitFor(() => stream.opened() === 1, 'the wait to open the stream');
    state.changes.push(change(2, 'user'));
    stream.push({
      id: 2,
      type: 'pick.changed',
      at: AT,
      data: {
        seq: 2,
        frameId: pickFrame.id,
        threadId: THREAD.id,
        action: 'like',
        author: 'user',
        at: AT,
      },
    });
    expect(await running).toMatchObject({ result: { changes: [{ seq: 2 }] } });
  });

  it('a cancelled wait_picks rejects at once and closes nothing it should keep', async () => {
    const { url } = await studio({ changes: [] });
    const handle = testTool(url);
    const running = runFeed({ action: 'wait_picks', since: 0, wait_timeout_s: 60 }, handle.tool);
    await waitFor(() => inputsOf('/rpc/picks/list').length > 0, 'the wait to ask for the picks');
    handle.cancel(new Error('cancelled'));
    await expect(running).rejects.toThrow('cancelled');
  });

  it('posts a note signed with the default author, naming frames and the turn', async () => {
    const { url } = await studio({ changes: [] });
    const outcome = await runFeed(
      {
        action: 'post',
        message: 'three variants',
        frames: [pickFrame.id],
        about: 'trn_0123456789',
        thread: 'red-scarf',
      },
      testTool(url).tool,
    );
    expect(outcome).toMatchObject({
      result: { turnId: 'trn_aaaaaaaaaa', about: 'trn_0123456789' },
    });
    expect(inputsOf('/rpc/turns/post')).toEqual([
      {
        projectId: PROJECT.id,
        thread: 'red-scarf',
        author: 'agent:tester',
        message: 'three variants',
        frameIds: [pickFrame.id],
        about: 'trn_0123456789',
      },
    ]);
  });

  it('signs a note with the call author and refuses the user before any call', async () => {
    const { url } = await studio({ changes: [] });
    const { tool } = testTool(url);
    await runFeed({ action: 'post', message: 'x', author: 'agent:fern' }, tool);
    expect(inputsOf('/rpc/turns/post')).toMatchObject([{ author: 'agent:fern' }]);
    const before = seen.length;
    expect(await runFeed({ action: 'post', message: 'x', author: 'user' }, tool)).toMatchObject({
      exitCode: 1,
      error: { code: 'INVALID_INPUT' },
    });
    expect(seen).toHaveLength(before);
  });

  it('refuses every field outside its action row and a post without message, sending nothing', async () => {
    const { url } = await studio({ changes: [] });
    const { tool } = testTool(url);
    const strays: Record<string, Record<string, unknown>> = {
      picks: { message: 'x' },
      wait_picks: { limit: 3 },
      post: { message: 'x', since: 1 },
    };
    for (const action of Object.keys(FEED_FIELDS)) {
      expect(await runFeed({ action, ...strays[action] } as never, tool), action).toMatchObject({
        exitCode: 1,
        error: { code: 'INVALID_INPUT' },
      });
    }
    expect(await runFeed({ action: 'post' }, tool)).toMatchObject({
      exitCode: 1,
      error: { message: expect.stringContaining('message') as unknown },
    });
    expect(seen).toHaveLength(0);
  });

  it('refuses a call that names no project, sending nothing', async () => {
    const { url } = await studio({ changes: [] });
    const calls = [{ action: 'picks' }, { action: 'wait_picks' }, { action: 'post', message: 'x' }];
    for (const call of calls) {
      expect(await feed(call as never, testTool(url).tool), call.action).toMatchObject({
        exitCode: 1,
        error: { code: 'INVALID_INPUT', message: expect.stringContaining('project') as unknown },
      });
    }
    expect(seen).toHaveLength(0);
  });
});
