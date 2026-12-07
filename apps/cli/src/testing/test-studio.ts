import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { constants, setPriority } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SPA_CLIENT_NAME } from '@onart/contracts';
import { createStudioClient } from '../studio-client.ts';

import type { ChildProcess } from 'node:child_process';

const SERVER_MAIN = fileURLToPath(
  new URL('../../../server/src/testing/main-no-gpu.ts', import.meta.url),
);
/** Scratch under the repo's `.cache` (E:): a project's output root may not lie on C:. */
const CACHE_DIR = fileURLToPath(new URL('../../../../.cache', import.meta.url));
/** How long the studio gets to leave after it is told to stop, before it is ended: cleanup, never a test's wait. */
const EXIT_GRACE_MS = 10_000;

/** A studio process of a test's own: the real server with the no-GPU probe and the stub engine, and its scratch folder. */
export interface TestStudio {
  readonly child: ChildProcess;
  /** The scratch folder under the repo's `.cache`; the studio's data lives in `data/`. */
  readonly scratch: string;
  /**
   * The studio's URL, once it prints that it listens. It rejects with everything the studio printed when the studio exits
   * first, so a start that cannot happen ends at once and a start that hangs ends at the caller's own hang detector.
   */
  readonly listening: Promise<string>;
  /** Everything the studio printed so far (stdout and stderr): shown when a test fails. */
  output(): string;
  /** Tells the studio to stop, waits for its exit (ending it when it does not leave), and removes the scratch folder. */
  stop(url?: string): Promise<void>;
}

/**
 * Starts a studio process on port 0 with a data folder of its own. The process is made before anything waits for it, so
 * the caller can always stop it, whatever its start did. Its start is a read of some 1500 modules, bound by the
 * file system and by the machine's load, so it runs a step above the test workers that fill the CPUs around it.
 */
export const spawnTestStudio = (prefix: string): TestStudio => {
  mkdirSync(CACHE_DIR, { recursive: true });
  const scratch = mkdtempSync(join(CACHE_DIR, prefix));
  const child = spawn(
    process.execPath,
    [SERVER_MAIN, '--data-dir', join(scratch, 'data'), '--port', '0'],
    { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
  );
  if (child.pid !== undefined) {
    try {
      setPriority(child.pid, constants.priority.PRIORITY_ABOVE_NORMAL);
    } catch {
      // The raise is a courtesy to the start: a refused one leaves the studio at the normal priority.
    }
  }
  let printed = '';
  const listening = new Promise<string>((resolve, reject) => {
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      printed += chunk;
      const found = /listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(printed);
      if (found?.[1] !== undefined) {
        resolve(found[1]);
      }
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      printed += chunk;
    });
    child.once('exit', (code) => {
      reject(new Error(`The server exited with ${String(code)}: ${printed}`));
    });
  });
  const stop = async (url?: string): Promise<void> => {
    const exited =
      child.exitCode === null ? new Promise((resolve) => child.once('exit', resolve)) : undefined;
    if (url !== undefined && exited !== undefined) {
      await createStudioClient(url, SPA_CLIENT_NAME)
        .system.shutdown(undefined, { signal: AbortSignal.timeout(5000) })
        .catch(() => undefined); // a studio that cannot answer is ended below
    }
    if (exited !== undefined) {
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, EXIT_GRACE_MS))]);
    }
    if (child.exitCode === null) {
      child.kill();
    }
    rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
  };
  return { child, scratch, listening, output: () => printed, stop };
};
