import { QueryClient } from '@tanstack/vue-query';
import { describe, expect, it } from 'vitest';

import { createStudioQueries } from '../../shared/api/index.ts';
import { fakeAgentStudio, fakeCall } from '../../testing/agent-studio.ts';
import { applyAgentEvent, putCall } from './patch.ts';

import type { AgentCallsResult, StudioEvent } from '@onart/contracts';
import type { InfiniteData } from '@tanstack/vue-query';

const pages = (...groups: number[][]): InfiniteData<AgentCallsResult, number | undefined> => ({
  pages: groups.map<AgentCallsResult>((seqs, i) => ({
    calls: seqs.map((seq) => fakeCall(seq)),
    more: i < groups.length - 1,
  })),
  pageParams: groups.map(() => undefined),
});

const seqs = (data: ReturnType<typeof pages> | undefined) =>
  data?.pages.map((page) => page.calls.map((call) => call.seq));

describe('putCall', () => {
  it('leaves a cold log cold', () => {
    expect(putCall(undefined, fakeCall(1))).toBeUndefined();
  });

  it('puts a newer call on top of the first page', () => {
    expect(seqs(putCall(pages([2, 1]), fakeCall(3)))).toEqual([[3, 2, 1]]);
  });

  it('replaces a known row in place, whichever page holds it', () => {
    const next = putCall(pages([4, 3], [2, 1]), fakeCall(2, { outcome: 'CANCELLED' }));
    expect(seqs(next)).toEqual([
      [4, 3],
      [2, 1],
    ]);
    expect(next?.pages[1]?.calls[0]?.outcome).toBe('CANCELLED');
  });

  it('keeps the identity of every page that does not hold the changed row', () => {
    const before = pages([4, 3], [2, 1]);
    const next = putCall(before, fakeCall(2, { outcome: 'CANCELLED' }));
    expect(next?.pages[0]).toBe(before.pages[0]);
    expect(next?.pages[1]).not.toBe(before.pages[1]);
  });

  it('leaves an older row that no loaded page holds to the next page', () => {
    expect(seqs(putCall(pages([9, 8]), fakeCall(3)))).toEqual([[9, 8]]);
  });

  it('puts the first call into an empty log', () => {
    expect(seqs(putCall(pages([]), fakeCall(1)))).toEqual([[1]]);
  });
});

describe('applyAgentEvent', () => {
  const at = '2026-10-19T10:00:00.000Z';

  it('writes agent.mcp into agent.status and ignores other events', () => {
    const orpc = createStudioQueries(fakeAgentStudio().gallery.studio.client);
    const queryClient = new QueryClient();
    const status = {
      enabled: true,
      state: 'listening',
      port: 9243,
      url: 'http://127.0.0.1:9243/mcp',
    };
    expect(
      applyAgentEvent(queryClient, orpc, {
        id: 1,
        type: 'agent.mcp',
        at,
        data: status,
      } as StudioEvent),
    ).toBe(true);
    expect(queryClient.getQueryData(orpc.agent.status.key({ type: 'query' }))).toEqual(status);
    expect(
      applyAgentEvent(queryClient, orpc, {
        id: 2,
        type: 'settings.changed',
        at,
        data: {},
      } as StudioEvent),
    ).toBe(false);
  });
});
