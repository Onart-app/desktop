// The agent module's fakes: a scripted MCP run, an in-memory call log and a clock that moves only when asked.

export { makeFakeMcp } from './fake-mcp.ts';
export type { FakeMcpRun, FakeMcpStep } from './fake-mcp.ts';
export { makeMemoryAgentCalls } from './memory-agent-calls.ts';
export { makeSteppedTime } from './stepped-time.ts';
export { makeMemoryUserPath } from './memory-user-path.ts';
