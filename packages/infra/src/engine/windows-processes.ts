import { z } from 'zod';

import { parseListenerPid, runNetstat } from './netstat.ts';
import { psString, runPowerShell } from './powershell.ts';

import type { RunNetstat } from './netstat.ts';
import type { RunPowerShell } from './powershell.ts';
import type { PortOwner, ProcessFacts, ProcessInfo } from '@onart/core';

/** One `Win32_Process` as the scripts below print it. */
const FactsSchema = z.object({
  pid: z.int().positive(),
  parentPid: z.int().nonnegative(),
  exePath: z.string().nullable(),
  commandLine: z.string().nullable(),
  startedAt: z.iso.datetime(),
});

/**
 * PowerShell that turns a CIM process `$p` into the facts object; CreationDate goes out as
 * UTC with milliseconds, the same text every query prints for the same process.
 */
const FACTS = String.raw`function Facts($p) {
  [pscustomobject]@{
    pid = [int]$p.ProcessId
    parentPid = [int]$p.ParentProcessId
    exePath = $p.ExecutablePath
    commandLine = $p.CommandLine
    startedAt = $p.CreationDate.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", [Globalization.CultureInfo]::InvariantCulture)
  }
}
`;

const processById = (pid: number): string =>
  `Get-CimInstance Win32_Process -Filter "ProcessId = ${String(pid)}"`;

const describeScript = (pid: number): string =>
  `${FACTS}$p = ${processById(pid)}\nif ($p) { Facts $p | ConvertTo-Json -Compress }`;

/** The root and its descendants (breadth first); a child must not predate its parent (PID reuse). */
const treeScript = (pid: number): string => `${FACTS}$all = @(Get-CimInstance Win32_Process)
$found = [System.Collections.Generic.List[object]]::new()
foreach ($p in $all) { if ($p.ProcessId -eq ${String(pid)}) { $found.Add($p) } }
for ($i = 0; $i -lt $found.Count; $i++) {
  $parent = $found[$i]
  foreach ($c in $all) {
    if ($c.ParentProcessId -eq $parent.ProcessId -and $c.CreationDate -ge $parent.CreationDate -and $c.ProcessId -ne $parent.ProcessId) { $found.Add($c) }
  }
}
ConvertTo-Json -Compress -Depth 2 -InputObject @($found | ForEach-Object { Facts $_ })`;

/** Re-checks the facts and stops exactly that PID in one script, so the window is tiny. */
const terminateScript = (
  expected: ProcessFacts,
): string => `${FACTS}$p = ${processById(expected.pid)}
if (-not $p) { 'gone' }
elseif ((Facts $p).startedAt -ne ${psString(expected.startedAt)} -or $p.ExecutablePath -ne ${psString(expected.exePath ?? '')}) { 'mismatch' }
else {
  try { Stop-Process -Id ${String(expected.pid)} -Force; 'terminated' } catch { if (Get-Process -Id ${String(expected.pid)} -ErrorAction SilentlyContinue) { throw } else { 'gone' } }
}`;

/** Parses `describe`'s output: one facts object, or nothing. */
export const parseFacts = (output: string): ProcessFacts | undefined =>
  output === '' ? undefined : FactsSchema.parse(JSON.parse(output));

/** Parses `tree`'s output: a JSON array of facts (PowerShell prints `[]` for none). */
export const parseFactsList = (output: string): ProcessFacts[] =>
  output === '' ? [] : z.array(FactsSchema).parse(JSON.parse(output));

const TERMINATE_RESULTS = ['terminated', 'gone', 'mismatch'] as const;

/**
 * The real `ProcessInfo`: CIM `Win32_Process` for facts and trees, `netstat -ano` for port owners (no WMI: the
 * answer of a free port never waits on it; PowerShell is asked for the facts of a listener that exists),
 * `Stop-Process -Id` for a kill that first re-checks the start time and exe — never by image name. A refusal to kill (an
 * empty exe in the expected facts) is a `mismatch`.
 */
export const makeWindowsProcessInfo = (
  run: RunPowerShell = runPowerShell,
  netstat: RunNetstat = runNetstat,
): ProcessInfo => ({
  describe: async (pid) => parseFacts(await run(describeScript(pid))),
  portOwner: async (port): Promise<PortOwner | undefined> => {
    const pid = parseListenerPid(await netstat(), port);
    return pid === undefined
      ? undefined
      : { pid, facts: parseFacts(await run(describeScript(pid))) };
  },
  tree: async (pid) => parseFactsList(await run(treeScript(pid))),
  terminate: async (expected) => {
    if (expected.exePath === null || expected.exePath === '') {
      return 'mismatch';
    }
    return z.enum(TERMINATE_RESULTS).parse(await run(terminateScript(expected)));
  },
});
