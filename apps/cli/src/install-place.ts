import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Whether this CLI runs from the repo's sources: `apps/cli/package.json` lies above `src/`. An installed bundle (`cli.mjs` in
 * `<resources>\server`) has no such file, so every path the sources compute from the repo (its data folder, its `.git`, the
 * skill under `apps/cli/skill`) means nothing there.
 */
export const IN_REPO = existsSync(fileURLToPath(new URL('../package.json', import.meta.url)));

/**
 * The install folder of an installed CLI: `cli.mjs` lies in `<install>\resources\server`, as the shell's `installDir` is the
 * folder above its `resources`. Undefined in the repo.
 */
export const INSTALL_FOLDER = IN_REPO
  ? undefined
  : dirname(dirname(dirname(fileURLToPath(import.meta.url))));
