import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

import { z } from 'zod';

import { powershellExe } from '../engine/powershell.ts';
import { emptyFolder } from '../files/empty-folder.ts';

import type { ProcessSample } from '@onart/core';

// The reader of the PC's process table: one long-lived PowerShell of ours that compiles a few lines of C# once and
// then answers each `read` line on its stdin with every process's private working set, parent PID and start. A reading costs
// ≈ 5 ms of its CPU (a `Get-Process` call costs 0.4 s and has no private working set).

/** After its stdin is closed the reader gets this long to leave before it is ended by its handle. */
const LEAVE_GRACE_MS = 2000;

/** A file of the reader's temp folder this old is a crashed run's. */
const STALE_TEMP_MS = 3_600_000;

const MIB = 1024 * 1024;
/** The line the reader writes once it is compiled and listens. */
const READY_LINE = 'ready';

/**
 * The reader's script. `ntdll`'s `NtQuerySystemInformation(SystemProcessInformation)` gives, for every process, the private
 * working set (offset 8), the start time (32), the image name (56), the PID (80), the parent PID (88) and the whole working set
 * (144) of the 64-bit layout. The private working set is Task Manager's default «Memory» column; the whole one adds the mapped
 * pages (a model file mapped by `llama-server` is there, in no private set). Each row also carries the video memory the OS
 * counts for the process (`GPU Process Memory`, `Local Usage`, read through PDH: about 0.1 ms a read; never WMI). No backslash
 * or quote literal stands in the C# text, so it crosses the template and the encoded command unchanged.
 */
const READER_SCRIPT = `[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
$ErrorActionPreference = 'Stop'
if (-not [Environment]::Is64BitProcess) { exit 3 }
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class OnartProcessTable {
  [DllImport("ntdll.dll")] static extern int NtQuerySystemInformation(int cls, IntPtr buffer, int length, out int needed);
  [DllImport("pdh.dll", CharSet=CharSet.Unicode)] static extern uint PdhOpenQuery(string source, IntPtr user, out IntPtr query);
  [DllImport("pdh.dll", CharSet=CharSet.Unicode)] static extern uint PdhAddEnglishCounter(IntPtr query, string path, IntPtr user, out IntPtr counter);
  [DllImport("pdh.dll")] static extern uint PdhCollectQueryData(IntPtr query);
  [DllImport("pdh.dll", CharSet=CharSet.Unicode)] static extern uint PdhGetFormattedCounterArray(IntPtr counter, uint format, ref uint size, ref uint count, IntPtr items);
  [StructLayout(LayoutKind.Sequential)] struct CounterItem { public IntPtr name; public uint status; public long value; }
  static IntPtr buffer = IntPtr.Zero;
  static int size = 0;
  static IntPtr query = IntPtr.Zero;
  static IntPtr counter = IntPtr.Zero;
  static bool pdhTried = false;
  static IntPtr pdhBuffer = IntPtr.Zero;
  static uint pdhSize = 0;
  // Local Usage of every process: the video memory the process holds on the card (the OS's own count), by PID.
  // Null when the counter cannot be opened or read; the reader then tells -1 for every process.
  static Dictionary<long, long> VideoMemory() {
    try {
      if (!pdhTried) {
        pdhTried = true;
        string path = "" + (char)92 + "GPU Process Memory(*)" + (char)92 + "Local Usage";
        if (PdhOpenQuery(null, IntPtr.Zero, out query) != 0 || PdhAddEnglishCounter(query, path, IntPtr.Zero, out counter) != 0) { counter = IntPtr.Zero; }
      }
      if (counter == IntPtr.Zero || PdhCollectQueryData(query) != 0) { return null; }
      uint count = 0;
      uint need = pdhSize;
      uint status = PdhGetFormattedCounterArray(counter, 0x400 | 0x1000, ref need, ref count, pdhBuffer);
      while (status == 0x800007D2) {
        if (pdhBuffer != IntPtr.Zero) { Marshal.FreeHGlobal(pdhBuffer); }
        pdhSize = need + 4096;
        pdhBuffer = Marshal.AllocHGlobal((int)pdhSize);
        need = pdhSize;
        status = PdhGetFormattedCounterArray(counter, 0x400 | 0x1000, ref need, ref count, pdhBuffer);
      }
      if (status != 0) { return null; }
      Dictionary<long, long> byPid = new Dictionary<long, long>();
      int stride = Marshal.SizeOf(typeof(CounterItem));
      for (int i = 0; i < count; i++) {
        CounterItem item = (CounterItem)Marshal.PtrToStructure(IntPtr.Add(pdhBuffer, i * stride), typeof(CounterItem));
        string name = Marshal.PtrToStringUni(item.name);
        int end = name.IndexOf((char)95, 4);
        long pid;
        if (name.StartsWith("pid_") && end > 4 && long.TryParse(name.Substring(4, end - 4), out pid) && item.status == 0) {
          long held;
          byPid.TryGetValue(pid, out held);
          byPid[pid] = held + item.value;
        }
      }
      return byPid;
    } catch (Exception) {
      return null;
    }
  }
  static void Json(StringBuilder sb, string text) {
    sb.Append((char)34);
    foreach (char c in text) {
      if (c == (char)34 || c == (char)92) { sb.Append((char)92).Append(c); }
      else if (c < (char)32) { sb.Append((char)92).Append("u").Append(((int)c).ToString("x4")); }
      else { sb.Append(c); }
    }
    sb.Append((char)34);
  }
  public static string Read() {
    if (buffer == IntPtr.Zero) { size = 1 << 20; buffer = Marshal.AllocHGlobal(size); }
    int needed;
    int status;
    while ((status = NtQuerySystemInformation(5, buffer, size, out needed)) == unchecked((int)0xC0000004)) {
      Marshal.FreeHGlobal(buffer);
      size = Math.Max(size * 2, needed + 65536);
      buffer = Marshal.AllocHGlobal(size);
    }
    if (status != 0) { throw new InvalidOperationException("NtQuerySystemInformation " + status); }
    Dictionary<long, long> video = VideoMemory();
    StringBuilder sb = new StringBuilder("[");
    int offset = 0;
    bool first = true;
    while (true) {
      IntPtr p = IntPtr.Add(buffer, offset);
      int next = Marshal.ReadInt32(p, 0);
      long pid = Marshal.ReadIntPtr(p, 80).ToInt64();
      if (pid != 0) {
        long ppid = Marshal.ReadIntPtr(p, 88).ToInt64();
        long priv = Marshal.ReadInt64(p, 8);
        long created = Marshal.ReadInt64(p, 32);
        long ws = Marshal.ReadInt64(p, 144);
        int nameBytes = (ushort)Marshal.ReadInt16(p, 56);
        string name = nameBytes == 0 ? "" : Marshal.PtrToStringUni(Marshal.ReadIntPtr(p, 64), nameBytes / 2);
        if (!first) { sb.Append(','); }
        first = false;
        sb.Append('[').Append(pid).Append(',').Append(ppid).Append(',');
        Json(sb, DateTime.FromFileTimeUtc(created).ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", System.Globalization.CultureInfo.InvariantCulture));
        sb.Append(',').Append(priv).Append(',');
        Json(sb, name);
        long onCard = -1;
        if (video != null) { onCard = 0; video.TryGetValue(pid, out onCard); }
        sb.Append(',').Append(ws).Append(',').Append(onCard).Append(']');
      }
      if (next == 0) { break; }
      offset += next;
    }
    return sb.Append(']').ToString();
  }
}
'@
[Console]::Out.WriteLine('${READY_LINE}')
while (($line = [Console]::In.ReadLine()) -ne $null) {
  if ($line -eq 'read') { [Console]::Out.WriteLine([OnartProcessTable]::Read()) }
}
exit 0
`;

/**
 * One reading's line: `[[pid, parentPid, startedAtIso, privateBytes, name, workingSetBytes, videoBytes], …]`; `videoBytes` is
 * -1 when the OS's counter of video memory could not be read.
 */
const RowsSchema = z.array(
  z.tuple([z.int(), z.int(), z.string(), z.number(), z.string(), z.number(), z.number()]),
);

/** The samples a reader's line holds; `undefined` for a line that is not one. */
export const samplesOf = (line: string): ProcessSample[] | undefined => {
  try {
    const rows = RowsSchema.safeParse(JSON.parse(line));
    return rows.success
      ? rows.data.map(([pid, parentPid, startedAt, bytes, name, workingBytes, videoBytes]) => ({
          pid,
          parentPid,
          startedAt,
          privateMb: bytes / MIB,
          workingMb: workingBytes / MIB,
          ...(videoBytes < 0 ? {} : { vramMb: videoBytes / MIB }),
          name,
        }))
      : undefined;
  } catch {
    // not JSON: a half line or a message of PowerShell's own; the refresh then counts as failed
    return undefined;
  }
};

/** What the reader process tells the sampler. */
export interface ReaderEvents {
  /** The reader compiled and listens. */
  readonly ready: () => void;
  /** One line of its answer. */
  readonly reply: (line: string) => void;
  /** The process is gone (it left, was ended, or could not be started). */
  readonly exit: () => void;
}

/** The reader process as the sampler drives it. */
export interface ReaderProcess {
  /** Asks for one reading. */
  ask(): void;
  /** Ends it: its stdin is closed, and it is ended by its own handle when it does not leave. */
  end(): void;
}

/** Starts a reader; a test brings a fake one. */
export type StartReader = (events: ReaderEvents) => ReaderProcess;

/**
 * Starts the real reader: a hidden Windows PowerShell with a pipe for stdin (the leash: a server that dies closes it and the
 * reader leaves) and its stdout read by lines. `tempDir` is where its compiler writes while it compiles (so nothing lands on C:).
 */
export const startPowerShellReader = (tempDir: string | undefined): StartReader => {
  let latest = 0; // the reader that started last: an older one that ends must not sweep under it
  return (events) => {
    latest += 1;
    const mine = latest;
    if (tempDir !== undefined) {
      mkdirSync(tempDir, { recursive: true });
      // what a crashed run left: older than any compile of this start
      void emptyFolder(tempDir, { before: Date.now() - STALE_TEMP_MS });
    }
    const child = spawn(
      powershellExe(),
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-EncodedCommand',
        Buffer.from(READER_SCRIPT, 'utf16le').toString('base64'),
      ],
      {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore'],
        env: tempDir === undefined ? process.env : { ...process.env, TEMP: tempDir, TMP: tempDir },
      },
    );
    let pending = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      pending += chunk;
      for (let end = pending.indexOf('\n'); end >= 0; end = pending.indexOf('\n')) {
        const line = pending.slice(0, end).trim();
        pending = pending.slice(end + 1);
        if (line === READY_LINE) {
          events.ready();
        } else if (line !== '') {
          events.reply(line);
        }
      }
    });
    // the reader may be gone when a line is written: the exit event tells the sampler
    child.stdin.on('error', () => undefined);
    child.once('error', events.exit);
    child.once('close', events.exit);
    child.once('close', () => {
      // the compiler's files are of no use once the reader is gone
      if (tempDir !== undefined && mine === latest) void emptyFolder(tempDir);
    });
    return {
      ask: () => {
        child.stdin.write('read\n');
      },
      end: () => {
        child.stdin.end();
        if (child.exitCode !== null || child.signalCode !== null) {
          return;
        }
        // by the handle we hold, never by name
        const kill = setTimeout(() => child.kill(), LEAVE_GRACE_MS);
        kill.unref();
        child.once('close', () => {
          clearTimeout(kill);
        });
      },
    };
  };
};
