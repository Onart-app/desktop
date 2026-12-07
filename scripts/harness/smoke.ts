/**
 * What the two smoke scripts (`smoke-app.ts`, `smoke-unpacked.ts`) share: a printed check that stops the run, and the frame around
 * a run: a port in the scripts' own range, a scratch data folder whose config moves the engine off the studio's port, the exit code
 * and the scratch folder removed at the end.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The first and last port a smoke run may use: clear of the studio's 9240 and the reserved 9223 to 9232. */
const PORT_RANGE = [9300, 9399] as const;

/** Prints `ok` or `FAIL` for a check; a failed one throws, which ends the run. */
export const check = (ok: boolean, what: string): void => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) throw new Error(what);
};

/** Asks `ready` every `everyMs` until it is true; false when `withinMs` pass first. */
export const until = async (
  ready: () => boolean | Promise<boolean>,
  withinMs: number,
  everyMs = 250,
): Promise<boolean> => {
  for (let waited = 0; waited <= withinMs; waited += everyMs) {
    if (await ready()) return true;
    await new Promise((done) => setTimeout(done, everyMs));
  }
  return false;
};

/** How a smoke run is set up: the port asked for (a string from the command line, or the default), and its scratch data folder. */
export interface SmokeSetup {
  port: string | undefined;
  defaultPort: number;
  dataDir: string;
  /** Further sections of the scratch `config.json` (the studio's model roots, say); `ports` is always the run's own. */
  config?: Readonly<Record<string, unknown>>;
  /** Keeps the data folder when the run fails, and names it in the failure line. */
  keepOnFailure?: boolean;
  /** Keeps the data folder when the run succeeds too (its owner deletes it). */
  keepOnSuccess?: boolean;
  /** Prints no `smoke passed` line: the run's own answer is the only thing on stdout. */
  quiet?: boolean;
}

/**
 * Runs `work` on a fresh data folder (`setup.dataDir`, emptied first, deleted after) whose `config.json` holds `setup.config` and puts
 * the server on the port and the engine on the next one (`keepOnSuccess` and `keepOnFailure` keep the folder). Prints `smoke passed`, or the failure under `name` and sets exit code 1.
 */
export const runSmoke = async (
  name: string,
  setup: SmokeSetup,
  work: (port: number, dataDir: string) => Promise<void>,
): Promise<void> => {
  const port = Number(setup.port ?? String(setup.defaultPort));
  let kept = false;
  try {
    if (!Number.isInteger(port) || port < PORT_RANGE[0] || port > PORT_RANGE[1]) {
      throw new Error(`--port must be ${String(PORT_RANGE[0])}-${String(PORT_RANGE[1])}`);
    }
    rmSync(setup.dataDir, { recursive: true, force: true });
    mkdirSync(setup.dataDir, { recursive: true });
    writeFileSync(
      join(setup.dataDir, 'config.json'),
      JSON.stringify({ ...setup.config, ports: { server: port, engine: port + 1 } }),
    );
    await work(port, setup.dataDir);
    kept = setup.keepOnSuccess === true;
    if (setup.quiet !== true) console.log('smoke passed');
  } catch (error) {
    kept = setup.keepOnFailure === true;
    const note = kept ? ` (its data folder is kept: ${setup.dataDir})` : '';
    console.error(`${name}: ${error instanceof Error ? error.message : String(error)}${note}`);
    process.exitCode = 1;
  } finally {
    if (!kept) {
      rmSync(setup.dataDir, { recursive: true, force: true, maxRetries: 30, retryDelay: 500 });
    }
  }
};
