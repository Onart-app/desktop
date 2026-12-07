import './node-guard.ts';

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { renderStartIntro } from './draw-start-intro/render.ts';

/*
 * `node scripts/draw-start-intro.ts`: writes `apps/shell/src/start-intro.generated.ts`, the Onart intro as a
 * script-free CSS animation for the shell's start page (skill add-motion). Run it when the motion in
 * `apps/web/src/shared/lib/motion` or the master paths change, and commit the output; `render.test.ts` fails while it is stale.
 */

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUT = join(ROOT, 'apps', 'shell', 'src', 'start-intro.generated.ts');

const text = renderStartIntro();
writeFileSync(OUT, text);
console.log(`start-intro.generated.ts: ${String(text.length)} bytes`);
