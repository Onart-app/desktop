import '../../node-guard.ts';

import { makeWindowsProcessInfo } from '@onart/infra';

import { parseWorldArgs, WorldUsageError } from './args.ts';
import { runWorld } from './run.ts';
import { REPO } from './world.ts';

/**
 * The world's entry: `node main.ts --scene empty|models|loras|params|gallery --web <dist> --data <dir> [--port n]
 * [--engine-port n] [--stub-step-ms n] [--follow-grace-sec n]` on the pinned Node 26. Starts the studio in the scene's
 * state, prints one JSON line (`WorldInfo`) and stays up until `POST <control>/control/stop`, `system.shutdown`, a
 * signal, or the shell it was told to follow (`POST <control>/control/follow`) is gone. Exit 0 after a clean stop,
 * 2 for a usage error, 1 for a failed start.
 */
try {
  const options = parseWorldArgs(process.argv.slice(2), REPO);
  const processes = makeWindowsProcessInfo();
  const running = await runWorld(options, {
    describe: (pid) => processes.describe(pid),
    onExit: () => {
      process.exit(0);
    },
  });
  const quit = (): void => {
    void running.stop();
  };
  process.once('SIGINT', quit);
  process.once('SIGTERM', quit);
  process.stdout.write(`${JSON.stringify(running.info)}\n`);
} catch (error) {
  if (error instanceof WorldUsageError) {
    process.stderr.write(`world: ${error.message}\n`);
    process.exit(2);
  }
  process.stderr.write(
    `world: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  process.exit(1);
}
