import { fileURLToPath } from 'node:url';

/** The fake `onart mcp --http` script (`fake-mcp-server.ts`, a plain Node script) as a file path. */
export const FAKE_MCP_SCRIPT: string = fileURLToPath(
  new URL('./fake-mcp-server.ts', import.meta.url),
);

/** The `--fake-*` switches of the fake MCP server; see the header of `fake-mcp-server.ts`. */
export interface FakeMcpServerOptions {
  /** Starts listening this long after the start. */
  listenDelayMs?: number;
  /** Keeps running when stdin closes. */
  ignoreStdin?: boolean;
  /** Exits with code 1 this long after it listens. */
  crashAfterMs?: number;
}

/**
 * What to start instead of `onart mcp --http` in a test: the running Node as `exe`, and `args` that begin with the fake script,
 * then `mcp --http --port <port>` as the real child gets them, then the `--fake-*` switches.
 */
export function fakeMcpCommand(
  port: number,
  options: FakeMcpServerOptions = {},
): { exe: string; args: string[] } {
  const flags: string[] = [
    ...(options.listenDelayMs === undefined
      ? []
      : ['--fake-listen-delay-ms', String(options.listenDelayMs)]),
    ...(options.ignoreStdin === true ? ['--fake-ignore-stdin'] : []),
    ...(options.crashAfterMs === undefined
      ? []
      : ['--fake-crash-after-ms', String(options.crashAfterMs)]),
  ];
  return {
    exe: process.execPath,
    args: [FAKE_MCP_SCRIPT, 'mcp', '--http', '--port', String(port), ...flags],
  };
}
