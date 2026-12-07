import type { ListPicks, ListTurns, PostTurn, TurnSheet } from '@onart/core';
import type { ApiContract } from '@onart/contracts';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** What the agent-in-the-gallery handlers call. */
export interface AgentRoutes {
  /** `turns.list`: generation turns with their notes, and standalone notes. */
  listTurns: ListTurns;
  /** `turns.post`: an agent's note. */
  postTurn: PostTurn;
  /** `turns.sheet`: a turn's contact sheet. */
  turnSheet: TurnSheet;
  /** `picks.list`: the pick journal and the liked, disliked or commented frames. */
  listPicks: ListPicks;
}

/**
 * The handlers of `turns.list | post | sheet` and `picks.list`: each only calls its use case;
 * `createRouter` spreads them into the router.
 */
export const agentRouter = (os: Implementer, deps: AgentRoutes) => ({
  turns: {
    list: os.turns.list.handler(({ input }) => deps.listTurns(input)),
    post: os.turns.post.handler(({ input }) => deps.postTurn(input)),
    sheet: os.turns.sheet.handler(({ input }) => deps.turnSheet(input)),
  },
  picks: { list: os.picks.list.handler(({ input }) => deps.listPicks(input)) },
});
