import { execFile } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { join, win32 } from 'node:path';
import { promisify } from 'node:util';

import { AppError } from '@onart/contracts';
import { conflictRefusal } from '@onart/core';

import { runPowerShell } from '../engine/powershell.ts';

import type { Recycler, RecyclerVerdict } from '@onart/core';
import type { RunPowerShell } from '../engine/powershell.ts';

const run = promisify(execFile);

/** Runs a Windows tool by its name and answers its stdout; a failing tool answers an empty text (its drive has no bin facts then). */
export type ReadTool = (tool: string, args: readonly string[]) => Promise<string>;

/** The tool by its System32 path, so one earlier on PATH never runs. */
const readTool: ReadTool = async (tool, args) => {
  const exe = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', `${tool}.exe`);
  try {
    return (await run(exe, [...args], { windowsHide: true, encoding: 'utf8' })).stdout;
  } catch {
    return ''; // the tool failed: the caller reads "nothing known" and refuses
  }
};

/** The environment variable that carries the path to the script, so no path (Cyrillic, quotes, `&`) ever stands in the script's text. */
const PATH_VARIABLE = 'ONART_RECYCLE_PATH';

/**
 * Sends the file to the bin and answers `ok`, or the name of the .NET exception that stopped it (ASCII, whatever language Windows
 * speaks). The script is ASCII only; `OnlyErrorDialogs` keeps a dialog from hanging the headless process.
 */
const RECYCLE_SCRIPT = `
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName Microsoft.VisualBasic
try {
  [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:${PATH_VARIABLE}, 'OnlyErrorDialogs', 'SendToRecycleBin')
  'ok'
} catch {
  $_.Exception.GetBaseException().GetType().Name
}`;

/** The registry key of a volume's Recycle Bin settings. */
const binKey = (guid: string): string =>
  `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\BitBucket\\Volume\\${guid}`;

/** The value of a REG_DWORD named `name` in `reg query`'s text. */
const dword = (text: string, name: string): number | undefined => {
  const hex = new RegExp(`${name}\\s+REG_DWORD\\s+0x([0-9a-f]+)`, 'i').exec(text)?.[1];
  return hex === undefined ? undefined : Number.parseInt(hex, 16);
};

/** The policy key whose `NoRecycleFiles` turns the bin off for every drive and whose `RecycleBinSize` overrides each drive's capacity. */
const POLICY_KEYS = [
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\Explorer',
  'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\Explorer',
] as const;

/**
 * The share of a drive's stated bin capacity a file may fill to be sent: the stated value is no safe bound, since a measured bin of
 * 13.9 GiB took a 13 GiB file and destroyed a 15 GiB one with the real limit somewhere between, so a file above this share is `too-big`.
 */
const BIN_SAFE_SHARE = 0.9;

/** The worst of the verdicts: one drive or policy that cannot hold the file decides. */
const worst = (verdicts: readonly RecyclerVerdict[]): RecyclerVerdict =>
  verdicts.includes('off') ? 'off' : verdicts.includes('too-big') ? 'too-big' : 'ok';

/** What the services of the recycler are made of; a test brings its own. */
export interface WindowsRecyclerDeps {
  /** Runs the recycling script; the real PowerShell helper by default. */
  readonly runPowerShell?: RunPowerShell;
  /** Runs `mountvol` and `reg`; the real ones by default. */
  readonly readTool?: ReadTool;
  /** The path with every link and junction followed; the system's own `realpath` by default. */
  readonly realPath?: (path: string) => Promise<string>;
}

/** What one drive's bin can hold of a file of `bytes`, from `mountvol` and `reg query`; a drive whose facts cannot be read is `off`. */
async function driveVerdict(
  tool: ReadTool,
  drive: string,
  bytes: number,
): Promise<RecyclerVerdict> {
  const volume = await tool('mountvol', [`${drive}\\`, '/L']);
  const guid = /Volume(\{[0-9a-f-]+\})/i.exec(volume)?.[1];
  if (guid === undefined) {
    return 'off';
  }
  const facts = await tool('reg', ['query', binKey(guid)]);
  const capacity = dword(facts, 'MaxCapacity');
  if (capacity === undefined || dword(facts, 'NukeOnDelete') === 1) {
    return 'off';
  }
  return bytes > capacity * 1024 * 1024 * BIN_SAFE_SHARE ? 'too-big' : 'ok';
}

/** The bin policies of this PC: the bin switched off for all drives, or a size policy whose capacity the drive's value does not show. */
async function policyVerdict(tool: ReadTool): Promise<RecyclerVerdict> {
  for (const key of POLICY_KEYS) {
    const facts = await tool('reg', ['query', key]); // no such key: no policy
    if (dword(facts, 'NoRecycleFiles') === 1 || dword(facts, 'RecycleBinSize') !== undefined) {
      return 'off';
    }
  }
  return 'ok';
}

/**
 * core's `Recycler` over the Windows Recycle Bin. `check` measures the file on disk and reads the bin facts without PowerShell
 * (`mountvol` names the volume, `reg query` gives its capacity in MiB and the «don't move files to the bin» flag, and the bin
 * policies) for the path's drive and the drive a link in it leads to: a file bigger than the capacity is deleted for good by the bin
 * while its call answers ok, so such a file is never sent. A drive whose facts cannot be read, or a file that cannot be measured,
 * is `off`. `recycle` is one PowerShell call (about 0.5 s) with the path in an environment variable.
 */
export function makeWindowsRecycler(deps: WindowsRecyclerDeps = {}): Recycler {
  const powershell = deps.runPowerShell ?? runPowerShell;
  const tool = deps.readTool ?? readTool;
  const resolveReal = deps.realPath ?? ((one: string) => realpath(one));
  return {
    check: async (path, bytes): Promise<RecyclerVerdict> => {
      const file = win32.resolve(path);
      let real: string;
      let size: number;
      try {
        // the file as it lies now: a size the caller knows from elsewhere (a catalog's pinned one) may be smaller than the file
        [real, size] = await Promise.all([resolveReal(file), stat(file).then((one) => one.size)]);
      } catch {
        return 'off'; // a file that cannot be measured is never sent: the caller refuses it
      }
      // a link or junction may lead to another drive, whose bin is the one that takes the file: every drive it reaches must hold it
      const drives = [
        ...new Set([file, real].map((one) => /^[a-z]:/i.exec(one)?.[0]?.toUpperCase())),
      ];
      if (drives.includes(undefined)) {
        return 'off'; // a network or device path has no bin of its own
      }
      const largest = Math.max(bytes, size);
      const verdicts = await Promise.all(
        drives.map((drive) => driveVerdict(tool, drive ?? '', largest)),
      );
      return worst([...verdicts, await policyVerdict(tool)]);
    },
    recycle: async (path) => {
      const file = win32.resolve(path);
      const answer = await powershell(RECYCLE_SCRIPT, { [PATH_VARIABLE]: file });
      if (answer === 'ok') {
        return;
      }
      if (answer === 'FileNotFoundException' || answer === 'DirectoryNotFoundException') {
        throw new AppError('NOT_FOUND', `${file} is gone`, { details: { path: file } });
      }
      if (answer === 'IOException' || answer === 'UnauthorizedAccessException') {
        throw conflictRefusal('in-use', `${file} is open in another program`, { path: file });
      }
      throw new AppError('INTERNAL', `The Recycle Bin did not take ${file} (${answer})`, {
        details: { path: file },
      });
    },
  };
}
