// A fake `onart mcp --http` for tests: a plain Node script, run as `node fake-mcp-server.ts mcp --http --port <p>` with
// the arguments of the real child plus the `--fake-*` flags below. It listens on 127.0.0.1:<port> (a TCP server that answers
// every connection with one line and closes it), and does what the real child must: ends when its stdin closes (the studio's
// leash), and exits with `MCP_PORT_BUSY_EXIT` (12) when the port is taken. Only erasable TypeScript: Node runs it as it is.
//
//   --fake-listen-delay-ms N   starts listening N ms after the start (default 0)
//   --fake-ignore-stdin        keeps running when stdin closes (forces the studio's verified kill)
//   --fake-crash-after-ms N    exits with code 1 N ms after it listens
import { createServer } from 'node:net';

import { readArgs } from '../engine/fake-script.ts';

const MCP_PORT_BUSY_EXIT = 12;
const argv = process.argv.slice(2);
const { valueOf } = readArgs(argv);
const port = Number(valueOf('--port'));
const delayMs = Number(valueOf('--fake-listen-delay-ms') ?? 0);
const crashAfterMs = valueOf('--fake-crash-after-ms');

if (!argv.includes('--fake-ignore-stdin')) {
  process.stdin.on('end', () => process.exit(0));
  process.stdin.on('close', () => process.exit(0));
}
process.stdin.resume();

const server = createServer((socket) => {
  socket.on('error', () => undefined); // a probe that connects and hangs up resets the connection
  socket.end('fake mcp\n');
});
server.on('error', (error: NodeJS.ErrnoException) => {
  process.stderr.write(`fake mcp: ${error.message}\n`);
  process.exit(error.code === 'EADDRINUSE' ? MCP_PORT_BUSY_EXIT : 1);
});
setTimeout(() => {
  server.listen(port, '127.0.0.1', () => {
    if (crashAfterMs !== undefined) {
      setTimeout(() => process.exit(1), Number(crashAfterMs));
    }
  });
}, delayMs);
