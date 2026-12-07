/*
 * Entry guard: Node 22 strips types too and would run this code silently on the
 * wrong runtime. Every entry imports this file first; below Node 26 it exits with code 10
 * (codes 0-5 belong to the CLI).
 */
const major = Number.parseInt(process.versions.node, 10);

if (major < 26) {
  process.stderr.write(
    `Onart needs Node 26 (node_modules/.bin/node.exe), got ${process.version} at ${process.execPath}\n`,
  );
  process.exit(10);
}
