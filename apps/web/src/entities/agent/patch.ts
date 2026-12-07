import type { StudioQueries } from '../../shared/api/index.ts';
import type { AgentCall, AgentCallsResult, AgentStatus, StudioEvent } from '@onart/contracts';
import type { InfiniteData, QueryClient } from '@tanstack/vue-query';

type Pages = InfiniteData<AgentCallsResult, number | undefined>;

/**
 * Puts one call into the cached log pages: a row that is there (same `seq`) is replaced in place (its outcome or its turn
 * changed), a newer one goes on top of the first page, an older one that no loaded page holds is left to the next «Ще».
 * A cold log stays cold.
 */
export function putCall(pages: Pages | undefined, call: AgentCall): Pages | undefined {
  if (pages === undefined) {
    return undefined;
  }
  const known = pages.pages.some((page) => page.calls.some((one) => one.seq === call.seq));
  if (known) {
    return {
      ...pages,
      // only the page holding the row is rebuilt, so the other pages keep their identity
      pages: pages.pages.map((page) =>
        page.calls.some((one) => one.seq === call.seq)
          ? { ...page, calls: page.calls.map((one) => (one.seq === call.seq ? call : one)) }
          : page,
      ),
    };
  }
  const newest = pages.pages[0]?.calls[0]?.seq ?? 0;
  if (call.seq < newest) {
    return pages;
  }
  return {
    ...pages,
    pages: pages.pages.map((page, i) =>
      i === 0 ? { ...page, calls: [call, ...page.calls] } : page,
    ),
  };
}

/**
 * The two events of the «Агент» section (`app/event-cache.ts` calls this): `agent.mcp` is written into `agent.status`, `agent.call`
 * into the cached log pages (`putCall`). True when the event was one of these.
 */
export function applyAgentEvent(
  queryClient: QueryClient,
  orpc: StudioQueries,
  event: StudioEvent,
): boolean {
  if (event.type === 'agent.mcp') {
    queryClient.setQueryData<AgentStatus>(orpc.agent.status.key({ type: 'query' }), event.data);
    return true;
  }
  if (event.type === 'agent.call') {
    queryClient.setQueriesData<Pages>(
      { queryKey: orpc.agent.calls.key({ type: 'infinite' }) },
      (pages) => putCall(pages, event.data),
    );
    return true;
  }
  return false;
}
