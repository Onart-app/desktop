/**
 * Installs the isolated ComfyUI engine in one idempotent command. Windows only, on the repo's Node 26:

 *   node scripts/engine-install.ts [--dry-run]

 * A thin CLI over the library `packages/infra/src/engine/install/` (`installEngine`), which
 * the studio calls too. The engine home is always <repo>\engines\comfy and also the source of
 * the tracked engine files. The uv cache is the environment's UV_CACHE_DIR when it is set and
 * off C: (the user's own `UV_CACHE_DIR`), else <home>\.uv-cache. Steps: guards (never C:, never
 * Comfy Desktop or model folders; git and uv at their minimum versions) -> free space ->
 * fetch ComfyUI at the pinned commit -> fetch the Python archive and install it with uv -> uv venv -> check the lock against
 * its file list -> fetch the lock's wheels and uv pip sync them (uv runs offline: every file is fetched and
 * checked first) -> render extra_model_paths.yaml -> check torch +
 * CUDA (one tiny operation on the device) -><home>\install.json (with the list of files it
 * put there). A re-run skips what is in place. The script installs the cu130 build (an NVIDIA
 * card of today); the studio picks the build of the PC it runs on.
 * --dry-run makes only read-only checks and prints each command instead of running it.
 * Exit codes: 0 done, 1 refused or failed (the message says why), 10 not Node 26.
 */
import './node-guard.ts';

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { makeCommandRunner } from '../packages/infra/src/engine/install/index.ts';

import { runCli } from './engine-install/cli.ts';

process.exitCode = await runCli(process.argv.slice(2), {
  repoDir: resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  platform: process.platform,
  env: process.env,
  run: makeCommandRunner(),
  out: (line) => {
    console.log(line);
  },
  err: (line) => {
    console.error(line);
  },
});
