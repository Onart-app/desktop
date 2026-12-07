import type {
  AgentCallsInput,
  AgentCallsResult,
  AgentReportInput,
  AgentReportResult,
  AgentSkill,
  AgentStatus,
  ApiContract,
} from '@onart/contracts';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** What the `agent` handlers call. */
export interface AgentSectionRoutes {
  agentSection: {
    /** The MCP server's switch, state and address. */
    status: () => AgentStatus;
    /** «Спробувати знову»: a failed MCP server is started afresh. */
    retry: () => Promise<AgentStatus>;
    /** A command's own failure for the call log: the call is the request's `x-onart-call`. */
    report: (context: unknown, input: AgentReportInput) => AgentReportResult;
    /** A page of the call log, newest first. */
    calls: (input: AgentCallsInput) => AgentCallsResult;
    /** The `onart` skill's text. */
    skill: () => Promise<AgentSkill>;
  };
}

/**
 * The handlers of the `agent` group: each only calls a use case. Not `agent-router.ts`, which is the agent in the
 * gallery (`turns.*`, `picks.list`).
 */
export const agentSectionRouter = (os: Implementer, deps: AgentSectionRoutes) => ({
  agent: {
    status: os.agent.status.handler(() => deps.agentSection.status()),
    retry: os.agent.retry.handler(() => deps.agentSection.retry()),
    report: os.agent.report.handler(({ input, context }) =>
      deps.agentSection.report(context, input),
    ),
    calls: os.agent.calls.handler(({ input }) => deps.agentSection.calls(input)),
    skill: os.agent.skill.handler(() => deps.agentSection.skill()),
  },
});
