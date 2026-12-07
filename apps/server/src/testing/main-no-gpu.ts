import '../node-guard.ts';

import { join } from 'node:path';

import { parseServerArgs } from '../args.ts';
import { loadConfig } from '../config.ts';
import { createApp } from '../create-app.ts';
import { runtimeLayout } from '../runtime-layout.ts';
import { serve } from '../serve.ts';
import { noGpu } from './no-gpu.ts';

import type { RuntimeLayout } from '../runtime-layout.ts';

// `main.ts` with the no-GPU probe, for tests that run the studio as a process (the CLI's e2e
// test): `node apps/server/src/testing/main-no-gpu.ts --data-dir <dir> --port 0`. Prints the same
// "listening on <url>" line; never runs nvidia-smi. Its engine home is an empty folder of its own data dir, never the
// repo's `engines/comfy`: what the test sees cannot depend on whether this PC has ComfyUI installed (an installed but
// stopped ComfyUI answers no memory reading, and the stub's held parts went unseen with it).
const repo = runtimeLayout();
const layout: RuntimeLayout = { ...repo, engineHome: (dataDir) => join(dataDir, 'no-engine') };
const app = createApp(await loadConfig(parseServerArgs(process.argv.slice(2)), layout), {
  gpu: noGpu,
  layout,
  onShutdown: () => process.exit(0),
});
const running = await serve(app);
process.stdout.write(`test studio listening on ${running.url}\n`);
