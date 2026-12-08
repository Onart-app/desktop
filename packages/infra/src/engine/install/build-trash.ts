import { win32 } from 'node:path';

import { makeWindowsRecycler } from '../../models/windows-recycler.ts';
import { newTally, nodeWalkFs, walkFolder } from '../../disk/folder-walk.ts';
import { runPowerShellWithin } from '../powershell.ts';

import type { BuildTrash, Recycler } from '@onart/core';
import type { RunPowerShell } from '../powershell.ts';

/** The environment variable that carries the folder to the script, so no path stands in the script's text. */
const PATH_VARIABLE = 'ONART_RECYCLE_FOLDER';

/**
 * Sends the folder to the bin and answers `ok`, or the name of the .NET exception that stopped it. ASCII only; `OnlyErrorDialogs`
 * keeps a dialog from hanging the headless process.
 */
const RECYCLE_FOLDER_SCRIPT = `
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName Microsoft.VisualBasic
try {
  [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($env:${PATH_VARIABLE}, 'OnlyErrorDialogs', 'SendToRecycleBin')
  'ok'
} catch {
  $_.Exception.GetBaseException().GetType().Name
}`;

/** How long one folder may take to reach the bin: an engine build holds tens of thousands of files, which the shell counts first. */
const RECYCLE_FOLDER_MS = 10 * 60_000;

/** What the build trash is made of; a test brings its own. */
export interface BuildTrashDeps {
  /** Whether the drive's bin can hold that many bytes; the Windows recycler's check by default. */
  readonly check?: Recycler['check'];
  /** Runs the script that sends the folder to the bin. */
  readonly runPowerShell?: RunPowerShell;
  /** The bytes of the folder's files; a walk of the folder by default. */
  readonly measure?: (folder: string) => Promise<number>;
}

/** The Windows recycler's check of what a drive's bin can hold. */
const binCheck = (): Recycler['check'] => {
  const recycler = makeWindowsRecycler();
  return (path, bytes) => recycler.check(path, bytes);
};

const measureFolder = async (folder: string): Promise<number> => {
  const tally = newTally();
  await walkFolder(folder, tally, { fs: nodeWalkFs, signal: new AbortController().signal });
  return tally.bytes;
};

/**
 * core's `BuildTrash` over the Windows Recycle Bin: the folder is measured, the bin of its drive is asked whether it can hold that
 * much (a folder bigger than the bin would be deleted for good by it, so such a folder is never sent), then the whole folder goes
 * to the bin in one PowerShell call. A folder the bin cannot hold, or that it refuses (a file open elsewhere), stays as it is.
 */
export const makeBuildTrash = (deps: BuildTrashDeps = {}): BuildTrash => {
  const check = deps.check ?? binCheck();
  const powershell = deps.runPowerShell ?? runPowerShellWithin(RECYCLE_FOLDER_MS);
  const measure = deps.measure ?? measureFolder;
  return async (folder) => {
    const path = win32.resolve(folder);
    try {
      if ((await check(path, await measure(path))) !== 'ok') {
        return 'kept';
      }
      return (await powershell(RECYCLE_FOLDER_SCRIPT, { [PATH_VARIABLE]: path })) === 'ok'
        ? 'recycled'
        : 'kept';
    } catch {
      return 'kept'; // the folder stays where it was, whole: the caller logs it, nothing is lost
    }
  };
};
