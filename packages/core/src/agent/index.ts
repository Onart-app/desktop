// The agent module: the MCP server the studio supervises and the log of agent calls.
// `apps/server` wires the factories.
export { makeCommandRegistration } from './application/command-registration.ts';
export type { CommandRegistration, CommandState } from './application/command-registration.ts';
export { makeListAgentCalls } from './application/list-agent-calls.ts';
export { makeMcpSupervisor } from './application/mcp-supervisor.ts';
export type { McpSupervisor } from './application/mcp-supervisor.ts';
export type {
  AgentCallRepository,
  McpLaunch,
  McpLauncher,
  McpProcessHandle,
  McpRecord,
  McpRecordStore,
  McpStarted,
  UserPath,
} from './application/ports.ts';
export { makeRecordAgentCall, makeReportAgentCall } from './application/record-agent-call.ts';
export type { RecordAgentCall } from './application/record-agent-call.ts';
export type { AgentCallEntry } from './domain/agent-call.ts';
