/**
 * One look at a Windows process: is the PID alive, and whose is it. The watch needs both to tell a server that is
 * still stopping from one that died, and a PID that Windows gave to another program since. The shell cannot import `infra`
 * (the process table of `makeWindowsProcessInfo` is behind that wall), so this is its own small binding: `process.kill(pid, 0)`
 * for "is there a process", and one PowerShell call (CIM `Win32_Process`, the same facts as the launcher's record) only when
 * there is. Never kills anything.
 */
import { spawn } from 'node:child_process';
import { join } from 'node:path';

/** What the record of a process holds, and what a look finds: the start time and the image path. */
export interface ProcessFacts {
  /** UTC ISO text. */
  readonly startedAt: string;
  readonly exePath: string;
}

/** The two looks the run record's state needs, behind a port so a test brings its own. */
export interface ProcessLook {
  /** Whether a process with this PID exists (`process.kill(pid, 0)`; EPERM still means it exists). */
  alive(pid: number): boolean;
  /** The facts of the process with this PID; undefined when none runs. Rejects when the look itself failed. */
  describe(pid: number): Promise<ProcessFacts | undefined>;
}

/** The longest the one PowerShell call may take; a late answer is treated as "unknown", not as a death. */
export const LOOK_TIMEOUT_MS = 20_000;

const SCRIPT = (pid: number): string => `[Console]::OutputEncoding = [Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
$p = Get-CimInstance Win32_Process -Filter "ProcessId = ${String(pid)}"
if ($p) {
  [pscustomobject]@{
    exePath = $p.ExecutablePath
    startedAt = $p.CreationDate.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", [Globalization.CultureInfo]::InvariantCulture)
  } | ConvertTo-Json -Compress
}
exit 0`;

const powershellExe = (): string =>
  join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );

const objectOf = (output: string): Record<string, unknown> => {
  const parsed: unknown = JSON.parse(output);
  if (typeof parsed !== 'object' || parsed === null)
    throw new Error('unexpected PowerShell output');
  return parsed as Record<string, unknown>;
};

/** Parses the script's output: one object, or nothing when no process has the PID. A process with no image path is refused. */
export const parseLook = (output: string): ProcessFacts | undefined => {
  if (output === '') return undefined;
  const { exePath, startedAt } = objectOf(output);
  // a protected process has no ExecutablePath: it cannot be ours
  if (typeof exePath !== 'string' || typeof startedAt !== 'string') {
    throw new Error('the process has no readable image path');
  }
  return { exePath, startedAt };
};

const describeWithPowerShell = (pid: number): Promise<ProcessFacts | undefined> =>
  new Promise((resolve, reject) => {
    const encoded = Buffer.from(SCRIPT(pid), 'utf16le').toString('base64');
    const child = spawn(
      powershellExe(),
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-EncodedCommand',
        encoded,
      ],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout: LOOK_TIMEOUT_MS },
    );
    const out: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
    child.once('error', reject);
    child.once('close', (code) => {
      if (code !== 0) {
        reject(new Error(`PowerShell ended with ${String(code)}`));
        return;
      }
      try {
        resolve(parseLook(Buffer.concat(out).toString('utf8').trim()));
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  });

/** The real look: Node for "is there a process", PowerShell for whose it is. */
export const nodeProcessLook: ProcessLook = {
  alive: (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'EPERM';
    }
  },
  describe: describeWithPowerShell,
};
