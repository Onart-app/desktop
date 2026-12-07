// The agent entity: the SPA's view of the agent control (its status, its skill text and its call log), kept current by
// the agent events. The queries read the studio; the patch applies one event to the cache.

export { useAgentCalls, useAgentSkill, useAgentStatus } from './queries.ts';
export { applyAgentEvent } from './patch.ts';
export { useAgentPulse } from './agent-pulse.ts';
