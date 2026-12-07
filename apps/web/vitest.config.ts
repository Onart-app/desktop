import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

/** Component and unit tests of the SPA: happy-dom, no CSS pipeline. */
export default defineConfig({
  plugins: [vue()],
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts'],
    css: false,
    // A test that does not stub its own `fetch` fails with the address, instead of reaching happy-dom's default origin.
    setupFiles: ['src/testing/no-fetch.ts', 'src/testing/language.ts'],
    // Each file still gets its own vm context and happy-dom window, so isolation stays per file; the worker is reused and the
    // window's keys are not copied onto a fresh global. The web project took 84-109 s alone with `forks` (462 windows, 37 % of
    // the time) and 42-48 s so. `isolate: false` fails (state leaks between files); do not use it.
    pool: 'vmThreads',
  },
});
