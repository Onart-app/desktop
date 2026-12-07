import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { AppError } from '@onart/contracts';

import { psString, runPowerShell } from '../engine/powershell.ts';

import type { RunPowerShell } from '../engine/powershell.ts';
import type { UserPath } from '@onart/core';

/** Runs `reg query <key> /v <name>` and gives its exit code and UTF-8 stdout (the code page is switched first, so a Cyrillic folder survives). */
export type RunRegQuery = (
  key: string,
  name: string,
) => Promise<{ code: number | null; out: string }>;

const execute = promisify(execFile);

const runRegQuery: RunRegQuery = async (key, name) => {
  try {
    // Verbatim: Node would escape the inner quotes as `\"`, which cmd hands to `reg` as part of the key's name, and `reg` finds nothing.
    const { stdout } = await execute(
      'cmd.exe',
      [`/d /s /c "chcp 65001 >nul & reg query "${key}" /v ${name}"`],
      { windowsHide: true, timeout: 15_000, encoding: 'utf8', windowsVerbatimArguments: true },
    );
    return { code: 0, out: stdout };
  } catch (error) {
    // `reg` exits 1 for a missing value: not a failure of this call, the caller then asks PowerShell
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'number') {
      return { code, out: '' };
    }
    throw new AppError('INTERNAL', 'reg.exe could not be run', { cause: error });
  }
};

/** The value `name` in the text `reg query` printed, `%VARS%` kept as stored; `undefined` when no line holds it. */
export const parseRegQuery = (output: string, name: string): string | undefined => {
  for (const line of output.split(/\r?\n/)) {
    // `reg` puts exactly four spaces before the value: anything past them, a leading space too, is the value
    const match = /^\s+(\S+)\s+REG_(?:EXPAND_)?SZ(?: {4}(.*))?\s*$/.exec(line);
    if (match?.[1]?.toLowerCase() === name.toLowerCase()) {
      return match[2] ?? '';
    }
  }
  return undefined;
};

/** PowerShell that prints the stored value unexpanded behind a marker, or nothing when there is none. */
const readScript = (
  subKey: string,
  name: string,
): string => `$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey(${psString(subKey)})
if ($key) {
  $v = $key.GetValue(${psString(name)}, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
  if ($null -ne $v) { 'value:' + $v }
}`;

/** The tail of the write: tells every top-level window the environment changed, so a new terminal reads the new PATH (5 s at most for a hung window). */
const BROADCAST = String.raw`Add-Type -Namespace Onart -Name Native -MemberDefinition '[DllImport("user32.dll", SetLastError=true, CharSet=CharSet.Auto)] public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, UIntPtr wParam, string lParam, uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);'
$result = [UIntPtr]::Zero
[void][Onart.Native]::SendMessageTimeout([IntPtr]0xffff, 0x1A, [UIntPtr]::Zero, 'Environment', 2, 5000, [ref]$result)`;

/** PowerShell that stores `text` as an expandable string unless the value is no longer `previous`, then broadcasts the change. */
const writeScript = (
  { subKey, name }: { subKey: string; name: string },
  text: string,
  previous: string | undefined,
  broadcast: boolean,
): string => `$key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey(${psString(subKey)})
$now = $key.GetValue(${psString(name)}, $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
$before = ${previous === undefined ? '$null' : psString(previous)}
if ($null -eq $before) { $same = ($null -eq $now) } else { $same = ($now -ceq $before) }
if (-not $same) { throw 'the PATH changed while it was being edited' }
$key.SetValue(${psString(name)}, ${psString(text)}, [Microsoft.Win32.RegistryValueKind]::ExpandString)
$key.Close()
${broadcast ? BROADCAST : ''}`;

/** What a test changes in {@link makeWindowsUserPath}. */
export interface WindowsUserPathOptions {
  /** The key under `HKCU`; `Environment`, where the user's variables live. */
  readonly subKey?: string;
  /** The value; `Path`. */
  readonly name?: string;
  /** Whether a write announces the change to the system (`WM_SETTINGCHANGE`); a test turns it off. Default `true`. */
  readonly broadcast?: boolean;
  readonly run?: RunPowerShell;
  readonly query?: RunRegQuery;
}

/**
 * The real {@link UserPath}: the read is one `reg query` (no PowerShell start, so a studio that finds the command
 * registered pays milliseconds), falling back to PowerShell's registry API only when `reg` found nothing, so a missing value is
 * never confused with a failed read. The write is PowerShell's registry API with `ExpandString` (`setx` truncates at 1024
 * characters and flattens `%VARS%`); it refuses a PATH that changed since it was read, and broadcasts `WM_SETTINGCHANGE`.
 */
export const makeWindowsUserPath = (options: WindowsUserPathOptions = {}): UserPath => {
  const { subKey = 'Environment', name = 'Path', broadcast = true } = options;
  const run = options.run ?? runPowerShell;
  const query = options.query ?? runRegQuery;
  return {
    read: async () => {
      const found = await query(`HKCU\\${subKey}`, name);
      if (found.code === 0) {
        const value = parseRegQuery(found.out, name);
        if (value !== undefined) {
          return value;
        }
      }
      const confirmed = await run(readScript(subKey, name));
      return confirmed.startsWith('value:') ? confirmed.slice('value:'.length) : undefined;
    },
    write: async (text, previous) => {
      await run(writeScript({ subKey, name }, text, previous, broadcast));
    },
  };
};
