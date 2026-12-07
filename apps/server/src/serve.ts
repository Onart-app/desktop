import type { RunningStudio, StudioApp } from './create-app.ts';

/**
 * Starts the app as a process does: `SIGINT` and `SIGTERM` stop it and exit 0. The studio process (`main.ts`) and the test
 * studio (`testing/main-no-gpu.ts`) both end here.
 */
export const serve = async (app: StudioApp): Promise<RunningStudio> => {
  const running = await app.start();
  const shutdown = (): void => {
    void app.stop().then(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  return running;
};
