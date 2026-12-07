import { spawn } from 'node:child_process';

import { describe, expect, it } from 'vitest';

import { runPowerShell } from './powershell.ts';

import type { ChildProcess } from 'node:child_process';

// A crash of a process that holds a session's plaintext leaves no dump of its memory. Windows Error
// Reporting copies a crashed process into the user's CrashDumps folder and its report queue unless the process, or
// the parent that started it, carries SetErrorMode's SEM_NOGPFAULTERRORBOX. Node sets it itself at start (libuv) and
// every child inherits it, ComfyUI and llama-server among them (measured on this PC: an access violation, an unhandled
// breakpoint and abort() left no report, event or dump). These tests pin that fact for the Node the studio runs on; the
// engine does not depend on it (`launch.py` sets the flag too, `test_launch.py`).

const SEM_NOGPFAULTERRORBOX = 0x2;

/** The SetErrorMode bits of each process (its kernel «default hard error mode»), read with `NtQueryInformationProcess`. */
const errorModesOf = async (pids: readonly number[]): Promise<number[]> => {
  const modes =
    await runPowerShell(`Add-Type -Namespace Probe -Name Nt -MemberDefinition '[DllImport("ntdll.dll")] public static extern int NtQueryInformationProcess(IntPtr process, int information, out uint value, int length, IntPtr returned);'
foreach ($id in ${pids.map(String).join(',')}) {
  $mode = [uint32]0
  $status = [Probe.Nt]::NtQueryInformationProcess([Diagnostics.Process]::GetProcessById($id).Handle, 12, [ref]$mode, 4, [IntPtr]::Zero)
  if ($status -ne 0) { throw "NtQueryInformationProcess answered $status" }
  $mode
}`);
  return modes.split(/\r?\n/).map(Number);
};

/** A child that only waits, started the way the launchers start the engine (hidden, its stdio piped). */
const idleChild = (): ChildProcess =>
  spawn(process.execPath, ['-e', 'setTimeout(() => undefined, 60000)'], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

describe.skipIf(process.platform !== 'win32')('crash reports of the studio’s processes', () => {
  it('Node keeps its own process and every child it starts, as the engine and the LLM server are, out of Windows Error Reporting', async () => {
    const child = idleChild();
    try {
      await new Promise<void>((resolve, reject) => {
        child.once('spawn', () => {
          resolve();
        });
        child.once('error', reject);
      });

      const modes = await errorModesOf([process.pid, child.pid ?? 0]);

      expect(modes.map((mode) => mode & SEM_NOGPFAULTERRORBOX)).toEqual([
        SEM_NOGPFAULTERRORBOX,
        SEM_NOGPFAULTERRORBOX,
      ]);
    } finally {
      child.kill(); // the process this test started, by its own handle
    }
  }, 60_000);
});
