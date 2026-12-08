// The agent settings section widget: the switch that lets agents control the studio, its state line, and the call log
// with its retry.

export { default as CSettingsAgent } from './index.vue';
export { default as CAgentSnippet } from './c-agent-snippet/index.vue';
export { AGENT_CLIENTS } from './agent-clients.ts';
export { CONNECT_WAYS, connectOf } from './agent-view.ts';
export type { ConnectWay } from './agent-view.ts';
export { useAgent } from './use-agent.ts';
export { useAgentClient } from './use-agent-client.ts';
