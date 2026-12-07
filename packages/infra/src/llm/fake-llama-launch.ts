import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

/** The fake llama-server script (`fake-llama-server.ts`, a plain Node script) as a file path. */
const FAKE_LLAMA_SCRIPT: string = fileURLToPath(new URL('./fake-llama-server.ts', import.meta.url));

/** The `--fake-*` switches of the fake llama-server; see the header of `fake-llama-server.ts`. */
export interface FakeLlamaOptions {
  /** `/health` says 503 until this file exists: the test ends the load by writing it, with no clock. */
  loadUntilFile?: string;
  /** Prints that failure's words (`oom`, `arch`, `load`, `mmproj`) and exits 1. */
  fail?: 'oom' | 'arch' | 'load' | 'mmproj';
  /** Each chat answer waits this long. */
  chatDelayMs?: number;
  /** Each chat answer is an error with this HTTP status. */
  chatStatus?: number;
  /** The chat answer's text; without it the answer is the request body as JSON text. */
  reply?: string;
}

/**
 * What to start instead of `llama-server.exe` in a test: the running Node as `exe`, and `args` that begin with the
 * fake script and its switches, followed by `llamaArgs` (the real server's arguments, e.g. the pure builder's).
 */
export function fakeLlamaCommand(
  options: FakeLlamaOptions = {},
  llamaArgs: readonly string[] = [],
): { exe: string; args: string[] } {
  const flags: [string, number | string | undefined][] = [
    ['--fake-load-until-file', options.loadUntilFile],
    ['--fake-fail', options.fail],
    ['--fake-chat-delay-ms', options.chatDelayMs],
    ['--fake-chat-status', options.chatStatus],
    ['--fake-reply', options.reply],
  ];
  return {
    exe: process.execPath,
    args: [
      FAKE_LLAMA_SCRIPT,
      ...flags.flatMap(([name, value]) => (value === undefined ? [] : [name, String(value)])),
      ...llamaArgs,
    ],
  };
}

/**
 * A free TCP port on 127.0.0.1, asked from the operating system (an ephemeral one, far from the studio's ranges
 * 9223–9232, 9240–9254 and 9260–9289). It is released again, so another process could take it before the caller does:
 * fine for a test that starts its fake at once.
 */
export async function freeLocalPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) => {
    server.listen(0, '127.0.0.1', done);
  });
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  await new Promise<void>((done) => {
    server.close(() => {
      done();
    });
  });
  return port;
}
