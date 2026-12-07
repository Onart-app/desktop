/*
 * Entry guard: Node 22 strips types too and would run this code silently on the
 * wrong runtime. Every entry imports this file first; below Node 26 it exits with code 10
 * (codes 0-8 belong to the CLI: `EXIT_CODES` in contracts `errors.ts`). It imports nothing, so it runs before any
 * dependency could fail to load; the CLI's one-JSON-object stdout rule holds here too.
 */
const major = Number.parseInt(process.versions.node, 10);

if (major < 26) {
  const message = `Onart needs Node 26 (node_modules/.bin/node.exe), got ${process.version} at ${process.execPath}`;
  // `onart mcp` speaks JSON-RPC on stdout: a foreign line there would break the framing.
  const line = `${JSON.stringify({ error: { code: 'WRONG_NODE', message } })}\n`;
  (process.argv[2] === 'mcp' ? process.stderr : process.stdout).write(line);
  process.stderr.write(`${message}\n`);
  process.exit(10);
}
