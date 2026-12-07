/**
 * The shell's half of «Оновити». The studio's act does the waiting, the download, the check of the hash and the copies, and then says
 * `stopping` with the installer's file name; this watch hears it and hands the studio over: the quit machine stops everything of ours
 * (`quit.handOver`), the installer starts detached with the update's silent arguments, and the shell exits. A studio that says
 * `stopping` for another reason, to make way for the other copy of Onart, has no installer: the shell stops what is left of it and
 * exits, so its window closes with it (a dev shell too, which has no installer port). The installer is only ever
 * a file in the data folder's updates folder, named by the studio; nothing a page sent is run. The way back (the page of a first start
 * that could not migrate) runs the kept previous installer the same way. All through ports.
 */
import { join } from 'node:path';

import {
  isHandedOver,
  UPDATE_FOLDER,
  UPDATE_INSTALLER_ARGS,
  UPDATE_RECORD_FILE,
  UpdateRecordSchema,
} from '@onart/contracts/light';

import { errorText } from './shell-log.ts';

import type { ShellPorts } from './ports.ts';
import type { UpdateRecord } from '@onart/contracts/light';
import type { Quit } from './quit.ts';
import type { ServerWatch } from './server-watch.ts';

/** How often the studio is asked whether the act has handed it over (the same rhythm as the taskbar's look). */
export const HAND_OVER_POLL_MS = 2000;

/** An installer's file name: plain characters and `.exe`, never a path. */
const INSTALLER_NAME = /^[A-Za-z0-9._-]{1,120}\.exe$/;

/** The path of installer `name` in the updates folder of `dataDir`; undefined when the name is not a plain installer file name. */
const installerPath = (dataDir: string, name: string): string | undefined =>
  INSTALLER_NAME.test(name) ? join(dataDir, UPDATE_FOLDER, name) : undefined;

/** The ports the hand-over uses. */
export type HandOverPorts = Pick<ShellPorts, 'api' | 'files' | 'log' | 'installer'> & {
  readonly clock?: ShellPorts['clock'];
};

/** Whether `file` is there; a look that fails says no. */
const present = (ports: Pick<ShellPorts, 'files'>, file: string): Promise<boolean> =>
  ports.files.exists(file).catch(() => false);

/** Starts the installer `file` with the update's arguments; true when the system started it. */
export const startInstaller = async (
  ports: Pick<ShellPorts, 'files' | 'log' | 'installer'>,
  file: string,
): Promise<boolean> => {
  if (ports.installer === undefined || !(await present(ports, file))) return false;
  try {
    await ports.installer.start(file, UPDATE_INSTALLER_ARGS);
    ports.log.info('installer-started', { file });
    return true;
  } catch (error) {
    ports.log.error('installer-start-failed', { file, reason: errorText(error) });
    return false;
  }
};

/** The update record as it stands in the data folder; undefined when there is none or it cannot be read (as the studio reads it). */
const readRecord = async (
  ports: Pick<ShellPorts, 'files'>,
  file: string,
): Promise<UpdateRecord | undefined> => {
  const text = await ports.files.readText(file);
  if (text === undefined) return undefined;
  try {
    const record = UpdateRecordSchema.safeParse(JSON.parse(text));
    return record.success ? record.data : undefined;
  } catch {
    // a record that cannot be read is none to the studio too
    return undefined;
  }
};

/**
 * Claims the hand-over before the stop begins: the record the studio's act wrote (`handed`) becomes `claimed`, and from then on the
 * act withdraws nothing, however long the stop takes. False when there is no such record any more (the act's patience ran out and it
 * withdrew it): the hand-over is then not made, and the studio is not stopped. The write is read back, since the act's own withdraw is
 * a read and a clear in another process.
 */
const claimHandedRecord = async (
  ports: Pick<ShellPorts, 'files'>,
  dataDir: string,
): Promise<boolean> => {
  const file = join(dataDir, UPDATE_FOLDER, UPDATE_RECORD_FILE);
  const record = await readRecord(ports, file);
  if (record === undefined || !isHandedOver(record)) return false;
  const claimed = `${JSON.stringify({ ...record, state: 'claimed' }, null, 2)}\n`;
  await ports.files.writeAtomic(file, claimed);
  if ((await readRecord(ports, file))?.state !== 'claimed') {
    await ports.files.writeAtomic(file, claimed);
  }
  return true;
};

/**
 * Withdraws the update record while it still says `handed` or `claimed` (no installer ran, so the studio is not under an update): the
 * studio that wrote it is stopped and cannot. The file is written as the studio's own record file clears it (`null`), so it reads as none.
 */
export const withdrawHandedRecord = async (
  ports: Pick<ShellPorts, 'files'>,
  dataDir: string,
): Promise<void> => {
  const file = join(dataDir, UPDATE_FOLDER, UPDATE_RECORD_FILE);
  const record = await readRecord(ports, file);
  if (record !== undefined && isHandedOver(record)) {
    await ports.files.writeAtomic(file, 'null\n');
  }
};

/** What {@link watchUpdateHandOver} is made from. */
export interface UpdateHandOverDeps {
  readonly ports: HandOverPorts;
  /** The data folder in force (it moves with a switch of the data folder, so it is read at each look). */
  readonly config: { readonly dataDir: string };
  readonly quit: Quit;
  /** The backend's watch: paused for the stop, or it would start the server again. */
  readonly watch: ServerWatch;
}

/**
 * Asks the studio every {@link HAND_OVER_POLL_MS} whether the act has handed it over and, once it has, stops the studio and runs the
 * installer it names (once: a second look finds the shell already leaving). A shell with no clock watches nothing; one with no installer
 * port (a dev run) hears only the other copy's ask. Returns the function that stops the watch.
 */
export const watchUpdateHandOver = ({
  ports,
  config,
  quit,
  watch,
}: UpdateHandOverDeps): (() => void) => {
  const { clock } = ports;
  if (clock === undefined) return () => undefined;
  let looking = false;
  /** The studio stops to make way for the other copy of Onart: nothing to run, the window closes with it. */
  const makeWay = async (): Promise<void> => {
    ports.log.info('other-copy-asked-to-close');
    watch.pause();
    await quit.handOver(() => Promise.resolve(true));
  };
  const look = async (): Promise<void> => {
    const stop = await ports.api.updateStop();
    if (stop?.kind === 'other-copy') {
      await makeWay();
      return;
    }
    // only a packaged app of the user has an installer to run
    if (stop === undefined || ports.installer === undefined) return;
    const { name } = stop;
    const file = installerPath(config.dataDir, name);
    if (file === undefined || !(await present(ports, file))) {
      ports.log.warn('hand-over-refused', { name });
      return;
    }
    // the claim comes before the stop: an act whose patience ran out has withdrawn the record, and the studio then stays as it is
    if (!(await claimHandedRecord(ports, config.dataDir))) {
      ports.log.warn('hand-over-unclaimed', { name });
      return;
    }
    ports.log.info('hand-over', { name });
    watch.pause();
    await quit.handOver(
      () => startInstaller(ports, file),
      () => withdrawHandedRecord(ports, config.dataDir),
    );
  };
  return clock.every(HAND_OVER_POLL_MS, () => {
    if (looking || quit.isQuitting()) return;
    looking = true;
    void look().finally(() => {
      looking = false;
    });
  });
};

/**
 * The previous installer the update kept, when the first start of the new version could not migrate: the record says `failed` and
 * names a plain installer file that is still in the updates folder. Its path, or undefined (the page then offers no way back).
 */
export const previousInstaller = async (
  ports: Pick<ShellPorts, 'files'>,
  dataDir: string,
): Promise<string | undefined> => {
  try {
    const text = await ports.files.readText(join(dataDir, UPDATE_FOLDER, UPDATE_RECORD_FILE));
    const record = UpdateRecordSchema.safeParse(text === undefined ? undefined : JSON.parse(text));
    if (!record.success || record.data.state !== 'failed' || record.data.previous === null) {
      return undefined;
    }
    const file = installerPath(dataDir, record.data.previous);
    return file !== undefined && (await present(ports, file)) ? file : undefined;
  } catch {
    // a record that cannot be read offers no way back: the page still says what failed
    return undefined;
  }
};
