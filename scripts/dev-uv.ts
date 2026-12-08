/**
 * Fetches the uv the engine install is pinned to, once, for the studio run from this repo:
 *
 *   node scripts/dev-uv.ts
 *
 * The zip comes from the pin's URL (`UV_PIN`), is kept only when its sha256 and size match, and `uv.exe` is unpacked from it to
 * `.cache/tools/uv/<version>/uv.exe`, where the repo's studio finds it and runs it instead of the uv on PATH. Nothing is installed
 * outside the repo and PATH is untouched. Exit codes: 0 there, 1 refused or failed (the message says why), 10 not Node 26.
 */
import './node-guard.ts';

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { devUvPlan, fetchDevUv, realPorts } from './dev-uv/fetch.ts';

const plan = devUvPlan(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
try {
  const done = await fetchDevUv(plan, realPorts());
  console.log(`uv ${plan.version}: ${done === 'present' ? 'already' : 'fetched'} at ${plan.exe}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
