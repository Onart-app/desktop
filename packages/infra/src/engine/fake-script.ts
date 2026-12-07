import type { ServerResponse } from 'node:http';

// What the fake child scripts and the fake servers built on them share (`llm/fake-llama-server.ts`, `mcp/fake-mcp-server.ts`,
// the server's fake llama-server). The scripts run as plain Node scripts: only erasable TypeScript, no workspace imports.

/** Reads `--name value` pairs off an argument list, as the real programs' arguments come. */
export interface ArgReader {
  /** The value after `name`, or `undefined`. */
  readonly valueOf: (name: string) => string | undefined;
  /** The value after `name` as a number, or `fallback`. */
  readonly numberOf: (name: string, fallback: number) => number;
}

/** Builds an {@link ArgReader} over `argv`. */
export const readArgs = (argv: readonly string[]): ArgReader => {
  const valueOf = (name: string): string | undefined => {
    const index = argv.indexOf(name);
    return index === -1 ? undefined : argv[index + 1];
  };
  return { valueOf, numberOf: (name, fallback) => Number(valueOf(name) ?? fallback) };
};

/** Answers with `body` as JSON. */
export const sendJson = (response: ServerResponse, status: number, body: unknown): void => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
};
