import './node-guard.ts';

import { lstatSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { nodeDataFolderRead } from './data-folder-look.ts';
import { IN_REPO, INSTALL_FOLDER } from './install-place.ts';
import { runCli } from './program.ts';

import type { CliEnvironment } from './environment.ts';

/** The studio's data dir (`<repo>/data`): `run/studio.pid` there names the running server's port. Only in the repo: an installed CLI knows no data folder. */
const DATA_DIR = fileURLToPath(new URL('../../../data', import.meta.url));

/** The repo's `.git`: a linked worktree's is a file, the main tree's a folder. */
const GIT_ENTRY = fileURLToPath(new URL('../../../.git', import.meta.url));

/** All of stdin as text; `onart run --prompt-file -` reads the prompt from it. */
const readStdin = async (): Promise<string> => {
  process.stdin.setEncoding('utf8');
  let text = '';
  for await (const chunk of process.stdin) {
    text += String(chunk);
  }
  return text;
};

/*
 * `onart` entry: the guard above runs first (exit 10 below Node 26); `onart mcp` is served by `mcp/serve.ts`,
 * which never prints on stdout but JSON-RPC. The exit code is set,
 * not forced, so stdout is flushed before the process ends.
 */
const environment: CliEnvironment = {
  env: process.env,
  cwd: process.cwd(),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  ...(IN_REPO ? { dataDir: DATA_DIR } : {}),
  ...(INSTALL_FOLDER === undefined
    ? {}
    : { install: { folder: INSTALL_FOLDER, look: nodeDataFolderRead() } }),
  worktree: IN_REPO && lstatSync(GIT_ENTRY, { throwIfNoEntry: false })?.isFile() === true,
  readStdin,
  // progress lines and notes on stderr only where a person reads them
  quiet: !process.stderr.isTTY,
};

if (process.argv[2] === 'mcp') {
  // `onart mcp` speaks JSON-RPC on stdout; `runCli` prints one JSON object there and must never run.
  // The SDK loads only in this mode.
  const { serveMcp } = await import('./mcp/serve.ts');
  process.exitCode = await serveMcp(process.argv.slice(3), environment, {
    stdin: process.stdin,
    endProcess: (code) => {
      process.exit(code);
    },
  });
} else {
  process.exitCode = await runCli(process.argv.slice(2), environment);
}
