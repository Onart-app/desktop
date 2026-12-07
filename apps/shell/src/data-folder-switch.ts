/**
 * `setDataFolder(path)` in the main process: the studio goes on in the same window and the same server process with the other
 * folder. The shell's own state (`userData`, the session, the instance lock and the logs under `<data-dir>\shell`) is fixed at the
 * start and stays where it is for this run; the next start reads the pointer. The order, each step ending the call when it fails and
 * nothing changing before the server has opened the new folder:

 * 1. the server judges the folder again (`settings.dataFolderCheck`; the page's own check is never trusted),
 * 2. `busy` while a job, a download or a save of the window is under way,
 * 3. the backend's watch pauses and the server is asked to serve the folder (`system.switchDataFolder`: it stops the old folder's
 *    work, closes its database, opens the new one; a folder that does not open leaves the old one in force, `failed`); an answer
 *    that never came is settled by what the server serves (its judge calls the folder in force `same`), so the pointer and the
 *    shell's records always follow the folder the server serves,
 * 4. the pointer is written atomically, only now that the server serves the folder (a failure asks the server to go back),
 * 5. the shell's own records (its record for the RAM figures, the folder every launcher call and log reads) move to the new folder,
 * 6. the watch resumes.

 * Nothing is moved and the old folder stays as it is. Only a run whose folder came from the pointer or the default may change it:
 * a run given `--data-dir` (an agent's, a test's) must never rewrite the user's pointer.
 */
import { dirname } from 'node:path';

import { checkDataDir } from './args.ts';
import { anyWork, workInFlight } from './busy-warning.ts';
import { POINTER_FILE, pointerText, shownRootOf } from './data-folder.ts';
import { createSaveTally } from './downloads.ts';
import { errorText } from './shell-log.ts';
import { NO_WATCH } from './server-watch.ts';
import { livePort } from './studio-endpoint.ts';

import type { DataFolderAnswer } from './bridge.ts';
import type { SaveTally } from './downloads.ts';
import type { DataFolderBridge } from './ipc.ts';
import type { ShellPorts, SwitchAnswer } from './ports.ts';
import type { Quit } from './quit.ts';
import type { ServerWatch } from './server-watch.ts';
import type { LifecycleConfig } from './server-lifecycle.ts';

/** The ports the switch uses; with no clock, a switch whose answer never came asks the server once what it serves. */
export type SwitchPorts = Pick<ShellPorts, 'api' | 'files' | 'log' | 'shellRecord' | 'clock'>;

/**
 * How often, and how far apart, the switch asks which folder the server serves when its answer never came: the server answers
 * 503 «switching» until the folder it moves to is open, which takes up to the old folder's whole stop and the new one's open.
 */
const SETTLE_ASKS = 60;
const SETTLE_PAUSE_MS = 2000;

/** What the switch is built from. */
export interface DataFolderSwitchDeps {
  readonly ports: SwitchPorts;
  /** The lifecycle config of this run (`dataDir` is the folder in force, and the switch moves it). */
  readonly config: LifecycleConfig;
  /** The pointer file to write; undefined when this run has none to change (dev, `--data-dir`). */
  readonly pointer: string | undefined;
  /** The quit machine: the switch is handed to it so a quit waits for it, and none starts once the app is leaving. */
  readonly quit: Quit;
  /** The backend's watch: paused while the server changes folder, resumed when the switch ends. */
  readonly watch?: ServerWatch;
  /** The saves of the window in flight: a switch stops the old folder's work, so it waits for them as for a job. */
  readonly saves?: SaveTally;
}

const FAILED: DataFolderAnswer = { ok: false, reason: 'failed' };
const BUSY: DataFolderAnswer = { ok: false, reason: 'busy' };

/** The folder the server accepts for `path` (as it resolved it), or the answer that ends the call. */
const judged = async (ports: SwitchPorts, path: string): Promise<string | DataFolderAnswer> => {
  let verdict;
  try {
    verdict = await ports.api.dataFolderCheck(path);
  } catch {
    return FAILED;
  }
  if (!verdict.ok) return { ok: false, reason: 'refused', why: verdict.reason };
  // The shell's own rules hold for the pointer as for `--data-dir`: absolute, local. A switch needs a pointer, which only an
  // installed app has, and an installed app keeps no guard on the system drive.
  return typeof checkDataDir(verdict.path, POINTER_FILE, { packaged: true }) === 'string'
    ? verdict.path
    : { ok: false, reason: 'refused', why: 'not-local' };
};

/**
 * Which of `folders` the server serves, by its judge: the folder in force is the one it calls `same`. Asked again while the server
 * does not answer (it is still moving) or names neither; undefined when it never says.
 */
const servedOf = async (
  ports: SwitchPorts,
  folders: readonly string[],
): Promise<string | undefined> => {
  for (let ask = 0; ask < SETTLE_ASKS; ask += 1) {
    for (const folder of folders) {
      const verdict = await ports.api.dataFolderCheck(folder).catch(() => undefined);
      if (verdict !== undefined && !verdict.ok && verdict.reason === 'same') return folder;
    }
    if (ports.clock === undefined) return undefined;
    await ports.clock.sleep(SETTLE_PAUSE_MS);
  }
  return undefined;
};

/** A switch whose outcome left the old folder in force (or none known). */
const FAILED_SWITCH: SwitchAnswer = { ok: false, reason: 'failed' };

/** The page's answer for a switch the server did not take, or undefined when it did. */
const refusalOf = (answer: SwitchAnswer): DataFolderAnswer | undefined => {
  if (answer.ok) return undefined;
  if (answer.reason === 'busy') return BUSY;
  return answer.reason === 'invalid' && answer.why !== undefined
    ? { ok: false, reason: 'refused', why: answer.why }
    : FAILED;
};

/** Makes the folder and writes the pointer atomically; false when either fails. */
const pointed = async (ports: SwitchPorts, folder: string, target: string): Promise<boolean> => {
  try {
    await ports.files.makeFolder(folder);
    await ports.files.writeAtomic(target, pointerText(folder));
    return true;
  } catch {
    return false;
  }
};

/**
 * Moves what the shell keeps for the studio of the folder in force: its record for the RAM figures leaves the old folder and the
 * folder every start, stop and log reads becomes the new one. A record that cannot be moved is logged: the studio already serves
 * the new folder, and a missing record costs a figure, never data.
 */
const moveRecords = async (
  ports: SwitchPorts,
  config: LifecycleConfig,
  folder: string,
): Promise<void> => {
  const said = (error: unknown): void => {
    ports.log.warn('shell-record-move-failed', { reason: errorText(error) });
  };
  await ports.shellRecord?.clear().catch(said);
  config.dataDir = folder;
  await ports.shellRecord?.write().catch(said);
};

/** The path the page sent as text, or undefined when it is anything else. */
const pathOf = (raw: unknown): string | undefined =>
  typeof raw === 'string' && raw.trim() !== '' && raw.length <= 1024 ? raw.trim() : undefined;

/** What one `setDataFolder` call works on: the folder the page named and the pointer file to write. */
interface Job {
  readonly path: string;
  readonly target: string;
}

/** The job, or the answer that ends the call before anything is asked. */
const accepted = (
  raw: unknown,
  pointer: string | undefined,
  occupied: boolean,
): Job | DataFolderAnswer => {
  if (pointer === undefined) return { ok: false, reason: 'unavailable' };
  const path = pathOf(raw);
  if (path === undefined) return { ok: false, reason: 'invalid' };
  return occupied ? FAILED : { path, target: pointer };
};

/**
 * The bridge's data folder: what `getDataFolder` answers and the `setDataFolder` that follows the order above. One switch at a
 * time; a second call while one runs answers `failed`.
 */
export const createDataFolderBridge = (deps: DataFolderSwitchDeps): DataFolderBridge => {
  const { ports, config, pointer, quit } = deps;
  const watch = deps.watch ?? NO_WATCH;
  const saves = deps.saves ?? createSaveTally();
  let working = false;

  /**
   * Asks the server to serve `folder` (`other` being the one it serves now) and answers what it came to. An answer that never came
   * (a timeout, a dropped connection: the server may have switched all the same) is settled by asking which of the two folders
   * the server serves: `ok` when it is `folder`, `failed` otherwise.
   */
  const switched = async (folder: string, other: string): Promise<SwitchAnswer> => {
    const answer = await ports.api.switchDataFolder(folder);
    if (answer.ok || answer.reason !== 'unanswered') return answer;
    const served = await servedOf(ports, [folder, other]);
    ports.log.warn('switch-unanswered', { asked: folder, served: served ?? 'unknown' });
    return served === folder ? { ok: true } : FAILED_SWITCH;
  };

  /** The server serves `folder` and the pointer names it, or the answer that says why not (the old folder in force). */
  const moved = async (folder: string, target: string): Promise<DataFolderAnswer | undefined> => {
    const refusal = refusalOf(await switched(folder, config.dataDir));
    if (refusal !== undefined) return refusal;
    if (await pointed(ports, folder, target)) return undefined;
    // the pointer would name a folder the next start cannot find the studio in: the server goes back to the folder in force
    if (!(await switched(config.dataDir, folder)).ok) {
      // the server stays on the folder the pointer could not name: the shell's records follow what it serves
      ports.log.error('switch-back-failed', { folder });
      await moveRecords(ports, config, folder);
    }
    return FAILED;
  };

  const run = async ({ path, target }: Job): Promise<DataFolderAnswer> => {
    const folder = await judged(ports, path);
    if (typeof folder !== 'string') return folder;
    if (anyWork(await workInFlight(ports.api, saves))) return BUSY;
    // The server leaves its folder on purpose: the watch must not take that for a death and start it again.
    watch.pause();
    try {
      const refusal = await moved(folder, target);
      if (refusal !== undefined) return refusal;
      await moveRecords(ports, config, folder);
      return { ok: true };
    } finally {
      watch.resume(livePort(config));
    }
  };

  return {
    get info() {
      return {
        path: config.dataDir,
        changeable: pointer !== undefined,
        root:
          pointer === undefined ? null : (shownRootOf(dirname(pointer), config.dataDir) ?? null),
      };
    },
    set: async (raw) => {
      const job = accepted(raw, pointer, working || quit.isQuitting());
      if ('ok' in job) return job;
      working = true;
      const answer = run(job);
      quit.track(answer);
      try {
        return await answer;
      } finally {
        working = false;
      }
    },
  };
};
