/// <reference types="vite/client" />

/**
 * Set by `apps/web/vite.config.ts`: true only in the instance SPA build for an agent instance
 * (`ONART_AGENT_SPA=1`), false in every other build. Undefined where nothing defines it (vitest).
 */
declare const __ONART_AGENT__: boolean | undefined;

/**
 * The stamp of this page's build, set by `apps/web/vite.config.ts` for a build only (the same value is written to `build.json` beside
 * `index.html`). Undefined in Vite's dev server and in tests: such a page has no build to compare.
 */
declare const __BUILD_STAMP__: string | undefined;
