/*
 * Entry guard of the repo's scripts, beside the apps' own copies: Node 22 strips types
 * too and would run a script silently on the wrong runtime. A script imports this file
 * first; below Node 26 it exits with code 10.
 */
const major = Number.parseInt(process.versions.node, 10);

if (major < 26) {
  process.stderr.write(
    `Onart scripts need Node 26 (the repository's pinned node, i.e. node_modules/.bin/node.exe), got ${process.version} at ${process.execPath}\n`,
  );
  process.exit(10);
}
