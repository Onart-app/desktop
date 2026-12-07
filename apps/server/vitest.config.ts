import { splitByWorker } from '../../vitest.config.ts';

/**
 * The server's tests in two projects (the files that touch the process in workers of their own, the rest in a shared one); the
 * global setup fails the run when a test creates the repo's `models/` folder. The real engines folder is guarded in every test
 * worker by the root config's setup (`scripts/checks/engines-untouched-setup.ts`).
 */
export default splitByWorker(import.meta.dirname, {
  globalSetup: ['./src/testing/models-folder-guard.ts'],
});
