/**
 * Writes the engine's file lists from the public indexes, at development time, after a lock or the Python pin changed:
 *
 *   node scripts/engine-install-files.ts [--platform windows] [--uv <uv.exe>]
 *
 * `--uv` is the uv the app ships (`UV_PIN` of `packages/infra/src/engine/install/pins.ts`, `.cache/tools/uv/<version>/uv.exe` once
 * `scripts/dev-uv.ts` fetched it, or unpacked under `.cache/app/uv`): which release of a
 * Python build a uv installs is part of that uv, so the archive pinned here is the one that uv asks its mirror for.
 * Per torch build, `engines/comfy/<lock>.files.json` holds the one wheel (or source archive) of every package its lock and the
 * build constraints pin, with the URL and sha256 it is fetched by and its size; `engines/comfy/python-archive.json` holds the
 * Python archive `uv python list` names. The install reads these and asks no index. Only Windows lists are written until
 * another platform has a release. Exit codes: 0 written, 1 a package without a file the lock allows, 10 not Node 26.
 */
import './node-guard.ts';

import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

import { makeCommandRunner } from '../packages/infra/src/engine/install/command-runner.ts';
import { PYTHON_VERSION, TORCH_BUILDS } from '../packages/infra/src/engine/install/pins.ts';

import { hashOfUrl, publicIndexes } from './engine-install/wheel-index.ts';
import { pythonArchiveOf, WINDOWS, writeLists } from './engine-install/wheel-lists.ts';

const resources = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'engines', 'comfy');
const { values } = parseArgs({
  options: {
    platform: { type: 'string', default: 'windows' },
    uv: { type: 'string', default: 'uv' },
  },
});

if (values.platform !== WINDOWS.id) {
  console.error(
    `only the ${WINDOWS.id} lists are written; another platform's come with its release`,
  );
  process.exitCode = 1;
} else {
  const env = Object.fromEntries(
    Object.entries(process.env).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, value]],
    ),
  );
  try {
    await writeLists({
      resources,
      builds: Object.values(TORCH_BUILDS),
      index: publicIndexes,
      platform: WINDOWS,
      archive: () =>
        pythonArchiveOf(PYTHON_VERSION, makeCommandRunner(), hashOfUrl, {
          uv: values.uv,
          cwd: resources,
          env,
        }),
      out: (line) => {
        console.log(line);
      },
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
