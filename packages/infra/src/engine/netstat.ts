import { execFile } from 'node:child_process';
import { join } from 'node:path';

import { AppError } from '@onart/contracts';

/** Runs `netstat -ano` and returns its text. */
export type RunNetstat = () => Promise<string>;

/** A call that does not finish in this time is ended: it only reads the kernel's table, so it takes well under a second. */
const NETSTAT_TIMEOUT_MS = 10_000;

/** The system `netstat.exe` by full path, so one earlier on PATH never runs. */
const netstatExe = (): string =>
  join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'NETSTAT.EXE');

/** The real `netstat -ano`: numeric, with PIDs, no name lookup and no WMI. `-p TCP` would list IPv4 rows only. */
const netstatOnce: RunNetstat = () =>
  new Promise((resolve, reject) => {
    execFile(
      netstatExe(),
      ['-ano'],
      { windowsHide: true, timeout: NETSTAT_TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => {
        if (error === null) {
          resolve(stdout);
          return;
        }
        reject(new AppError('INTERNAL', `netstat could not list the TCP table: ${error.message}`));
      },
    );
  });

/** `netstat -ano`, asked once more when it fails: under a full load the call itself has failed now and then, and a port's owner is worth a second look. */
export const runNetstat: RunNetstat = () => netstatOnce().catch(() => netstatOnce());

/**
 * The PID that listens on `port` at any local address, from `netstat -ano` text, or `undefined` when none does. A row is
 * `TCP  <local>:<port>  <remote>:<port>  <state>  <pid>`; an IPv6 local address is `[::]:<port>`. The state is worded by
 * Windows' language, so it is never read: a listener is the row whose remote address ends in `:0` (it has no peer yet), and the
 * PID is the last column.
 */
export const parseListenerPid = (output: string, port: number): number | undefined => {
  for (const line of output.split(/\r?\n/)) {
    const columns = line.trim().split(/\s+/);
    const [protocol, local, remote] = columns;
    const pid = columns.at(-1);
    if (protocol !== 'TCP' || columns.length < 5 || local === undefined || remote === undefined) {
      continue;
    }
    if (!remote.endsWith(':0') || pid === undefined || !/^\d+$/.test(pid)) {
      continue;
    }
    if (local.slice(local.lastIndexOf(':') + 1) === String(port)) {
      return Number(pid);
    }
  }
  return undefined;
};
