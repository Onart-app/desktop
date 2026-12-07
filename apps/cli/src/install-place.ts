import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Whether this CLI runs from the repo's sources: `apps/cli/package.json` lies above `src/`. An installed bundle (`cli.mjs` in
 * `<resources>\server`) has no such file, so every path the sources compute from the repo (its data folder, its `.git`, the
 * skill under `apps/cli/skill`) means nothing there.
 */
export const IN_REPO = existsSync(fileURLToPath(new URL('../package.json', import.meta.url)));
