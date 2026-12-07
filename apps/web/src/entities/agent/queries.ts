import { useInfiniteQuery, useQuery } from '@tanstack/vue-query';

import { useStudioApi } from '../../shared/api/index.ts';

/** The rows of the call log one page holds, and one next page brings. */
const AGENT_CALLS_PAGE = 50;

/**
 * Where the MCP server stands (`agent.status`: the switch, the state, the port and the address). `app/event-cache.ts` writes every
 * `agent.mcp` event into it, so it never goes stale on its own.
 */
export function useAgentStatus() {
  const { orpc } = useStudioApi();
  return useQuery(orpc.agent.status.queryOptions({ staleTime: Infinity }));
}

/**
 * The agents' call log, newest first, 50 rows a page (`agent.calls`, `before` = the last `seq` of the page before). The
 * `agent.call` events put new and changed rows into the cached pages (`applyAgentEvent`), so the log is live without a refetch.
 */
export function useAgentCalls() {
  const { orpc } = useStudioApi();
  return useInfiniteQuery(
    orpc.agent.calls.infiniteOptions({
      input: (before: number | undefined) => ({
        limit: AGENT_CALLS_PAGE,
        ...(before === undefined ? {} : { before }),
      }),
      initialPageParam: undefined as number | undefined,
      getNextPageParam: (last) => (last.more ? last.calls.at(-1)?.seq : undefined),
      staleTime: Infinity,
      shallow: true,
    }),
  );
}

/** The text of the `onart` skill (`agent.skill`); a build with none answers `NOT_FOUND`, which is not retried. */
export function useAgentSkill() {
  const { orpc } = useStudioApi();
  return useQuery(orpc.agent.skill.queryOptions({ staleTime: Infinity, retry: false }));
}
