import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

import type { Plugin } from 'vite';

/** The studio's address for the dev proxy: `ONART_URL` when set, else the default port. */
const STUDIO = process.env.ONART_URL ?? 'http://127.0.0.1:9240';

/**
 * Whether this build is the SPA of an agent instance: `ONART_AGENT_SPA=1` makes
 * `__ONART_AGENT__` true and `createStudioApp` exposes `window.__onart`. Every other build, the user's
 * `dist/` among them, gets false and the handle's code is dropped.
 */
const AGENT_SPA = process.env.ONART_AGENT_SPA === '1';

/** Where the design tokens, colour functions and mixins live. */
const STYLES = fileURLToPath(new URL('./src/app/styles', import.meta.url));

/** What the SPA bundle is made of, relative to the repo root: the app's sources and the contracts and translation trees it imports. */
const STAMP_SOURCES = [
  'apps/web/src',
  'apps/web/public',
  'packages/contracts/src',
  'packages/i18n/src',
];
const STAMP_FILES = ['apps/web/index.html', 'apps/web/package.json', 'apps/web/vite.config.ts'];

/**
 * The stamp of a build: a hash of the sources the bundle is made of (tests excluded), so a rebuild of the same sources
 * has the same stamp and no window offers a «new version» that is the same one.
 */
function sourcesStamp(): string {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const hash = createHash('sha1');
  const files = [
    ...STAMP_FILES,
    ...STAMP_SOURCES.flatMap((dir) =>
      readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && !entry.name.endsWith('.test.ts'))
        .map((entry) => relative(root, join(entry.parentPath, entry.name))),
    ),
  ]
    .map((file) => file.replaceAll('\\', '/'))
    .sort();
  for (const file of files) {
    hash
      .update(file)
      .update('\0')
      .update(readFileSync(join(root, file)))
      .update('\0');
  }
  return hash.digest('hex').slice(0, 12);
}

/**
 * Writes `build.json` (`{ "stamp": … }`) into the bundle: the page compares the stamp it was built as (`__BUILD_STAMP__`) with the one the server
 * serves, so a window left on an older build can offer the new one. The build only: the dev server has no bundle.
 */
function buildStamp(stamp: string): Plugin {
  return {
    name: 'onart-build-stamp',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'build.json', source: JSON.stringify({ stamp }) });
    },
  };
}

/**
 * Vite for the SPA. The studio serves `dist/` under `/app/`,
 * hence `base`. The dev server takes port 9242 (never 9223-9232, the Figma range) and
 * proxies the API, the frame files and the LoRA thumbnails to the studio; `changeOrigin` rewrites `Host`, which
 * the studio's DNS-rebinding guard checks. Every Sass file starts with the three global
 * partials, so a component writes `ink(secondary)` or `+focus-ring` with no import.
 */
export default defineConfig(({ command }) => {
  const stamp = command === 'build' ? sourcesStamp() : '';
  return {
    base: '/app/',
    plugins: [vue(), buildStamp(stamp)],
    define: {
      __ONART_AGENT__: JSON.stringify(AGENT_SPA),
      ...(command === 'build' ? { __BUILD_STAMP__: JSON.stringify(stamp) } : {}),
    },
    css: {
      preprocessorOptions: {
        sass: {
          loadPaths: [STYLES],
          additionalData: "@use 'variables' as *\n@use 'functions' as *\n@use 'mixins' as *\n",
        },
      },
    },
    server: {
      host: '127.0.0.1',
      port: 9242,
      strictPort: true,
      proxy: {
        '/rpc': { target: STUDIO, changeOrigin: true },
        '/files': { target: STUDIO, changeOrigin: true },
        '/assets': { target: STUDIO, changeOrigin: true },
        // the Hugging Face LoRAs' thumbnails: the studio's own WebPs
        '/hub': { target: STUDIO, changeOrigin: true },
      },
    },
    build: { outDir: 'dist', emptyOutDir: true },
  };
});
