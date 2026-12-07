import type { ToolContext } from '../tool-context.ts';

/** A `ToolContext` on the fake studio at `url` and what it wrote to stderr. */
export interface TestTool {
  readonly tool: ToolContext;
  readonly stderr: string[];
  /** Cancels the call: what the client's `notifications/cancelled` does. */
  readonly cancel: (reason?: unknown) => void;
}

/** Builds a tool context for a handler test: stderr recorded, polls at 10 ms, the call not cancelled. */
export function testTool(
  url: string,
  over: {
    env?: Record<string, string | undefined>;
    progress?: ToolContext['progress'];
    /** The length of a `wait_timeout_s` second in ms: a test that runs a wait out shrinks it. */
    secondMs?: number;
  } = {},
): TestTool {
  const stderr: string[] = [];
  const controller = new AbortController();
  return {
    stderr,
    cancel: (reason) => {
      controller.abort(reason);
    },
    tool: {
      io: {
        env: { ONART_URL: url, ...over.env },
        cwd: 'E:\\MyStudio',
        stdout: () => undefined,
        stderr: (text) => stderr.push(text),
        pollMs: 10,
        ...(over.secondMs !== undefined && { secondMs: over.secondMs }),
      },
      timeoutMs: 1000,
      author: 'agent:tester',
      signal: controller.signal,
      progress: over.progress,
    },
  };
}
