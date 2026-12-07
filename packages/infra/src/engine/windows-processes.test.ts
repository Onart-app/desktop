import { spawn } from 'node:child_process';
import { createServer } from 'node:net';

import { describe, expect, it } from 'vitest';

import { parseListenerPid } from './netstat.ts';
import { errorText } from './powershell.ts';
import { makeWindowsProcessInfo, parseFacts, parseFactsList } from './windows-processes.ts';

import type { AddressInfo } from 'node:net';

const FACTS = {
  pid: 4242,
  parentPid: 1,
  exePath: 'E:\\MyStudio\\engines\\comfy\\.venv\\Scripts\\python.exe',
  commandLine: 'python.exe launch.py',
  startedAt: '2026-10-16T01:32:04.338Z',
};

describe('the PowerShell output parsers', () => {
  it('reads one facts object, a list, or nothing', () => {
    expect(parseFacts(JSON.stringify(FACTS))).toEqual(FACTS);
    expect(parseFacts('')).toBeUndefined();
    expect(parseFactsList(JSON.stringify([FACTS]))).toEqual([FACTS]);
    expect(parseFactsList('[]')).toEqual([]);
    expect(
      parseFacts(JSON.stringify({ ...FACTS, exePath: null, commandLine: null })),
    ).toMatchObject({
      exePath: null,
    });
  });

  it('reads the listener of a port from netstat, at any local address, and none for a port nobody listens on', () => {
    const table = [
      '',
      'Active Connections',
      '',
      '  Proto  Local Address          Foreign Address        State           PID',
      '  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1180',
      '  TCP    127.0.0.1:9240         0.0.0.0:0              LISTENING       4242',
      '  TCP    127.0.0.1:9240         127.0.0.1:50321        ESTABLISHED     4242',
      '  TCP    127.0.0.1:50321        127.0.0.1:9240         ESTABLISHED     777',
      '  TCP    [::]:9250              [::]:0                 LISTENING       5150',
      '',
    ].join('\r\n');
    expect(parseListenerPid(table, 9240)).toBe(4242);
    expect(parseListenerPid(table, 9250)).toBe(5150);
    expect(parseListenerPid(table, 135)).toBe(1180);
    expect(parseListenerPid(table, 924)).toBeUndefined(); // a port that only ends alike
    expect(parseListenerPid(table, 50321)).toBeUndefined(); // connected, not listening
    expect(parseListenerPid('', 9240)).toBeUndefined();

    // Windows words the state in its own language: a listener is known by its remote address `:0`, not by `LISTENING`
    const german = [
      '  Proto  Lokale Adresse         Remoteadresse          Status          PID',
      '  TCP    0.0.0.0:9240           0.0.0.0:0              ABHÖREN         4242',
      '  TCP    127.0.0.1:9240         127.0.0.1:50321        HERGESTELLT     4242',
      '  TCP    [::]:9250              [::]:0                 ABHÖREN         5150',
    ].join('\r\n');
    expect(parseListenerPid(german, 9240)).toBe(4242);
    expect(parseListenerPid(german, 9250)).toBe(5150);
    expect(parseListenerPid(german, 50321)).toBeUndefined();
  });

  it('asks for no facts, and runs no PowerShell, when nobody listens on a port', async () => {
    let scripts = 0;
    const info = makeWindowsProcessInfo(
      () => {
        scripts += 1;
        return Promise.resolve('');
      },
      () => Promise.resolve('  TCP    127.0.0.1:9240   0.0.0.0:0   LISTENING   4242\r\n'),
    );
    expect(await info.portOwner(9250)).toBeUndefined();
    expect(scripts).toBe(0);
    expect(await info.portOwner(9240)).toEqual({ pid: 4242, facts: undefined });
    expect(scripts).toBe(1); // the listener's facts: the one query that has no other source
  });

  it('pulls the first error line out of CLIXML', () => {
    const clixml =
      '#< CLIXML\r\n<Objs Version="1.1.0.1"><S S="Error">Access is denied._x000D__x000A_</S><S S="Error">At line:1_x000D__x000A_</S></Objs>';
    expect(errorText(clixml)).toBe('Access is denied.');
    expect(errorText('plain\r\nsecond')).toBe('plain');
  });
});

describe.skipIf(process.platform !== 'win32')('makeWindowsProcessInfo on this machine', () => {
  const info = makeWindowsProcessInfo();

  it('finds this process as the owner of its listening port, with its facts', async () => {
    const server = createServer();
    // `::1`: netstat lists it among its IPv6 rows only, and a loopback bind asks Windows' firewall for nothing
    await new Promise<void>((done) => server.listen(0, '::1', done));
    const { port } = server.address() as AddressInfo;
    try {
      // Each PowerShell start costs seconds, and over 20 s on a PC under heavy load, while the 30 s hang limit covers one
      // test: every test here waits on one call at a time. The owner's facts come from the same script part as `describe`'s,
      // which the kill test below runs. The OS table may list a new listener a moment late: ask until it does (the test's
      // own limit ends a real miss).
      let owner = await info.portOwner(port);
      while (owner === undefined) {
        owner = await info.portOwner(port);
      }
      expect(owner.pid).toBe(process.pid);
      expect(owner.facts?.exePath?.toLowerCase()).toBe(process.execPath.toLowerCase());
      expect(owner.facts?.startedAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    } finally {
      server.close();
    }
  });

  it('lists this process as the root of its own tree', async () => {
    expect((await info.tree(process.pid))[0]?.pid).toBe(process.pid);
  });

  /** A Node child that idles until it is ended, and the promise of its exit. */
  const idleChild = () => {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      windowsHide: true,
    });
    const exited = new Promise((done) => child.once('exit', done));
    return { child, exited };
  };

  // Every test below waits on two PowerShell calls at most (see the port owner's test): the kill's three answers are three tests.
  it('kills a process whose facts still match', async () => {
    const { child, exited } = idleChild();
    const facts = await info.describe(child.pid ?? 0);
    expect(facts?.exePath?.toLowerCase()).toBe(process.execPath.toLowerCase());
    if (facts === undefined) {
      return;
    }
    expect(await info.terminate(facts)).toBe('terminated');
    await exited;
  });

  it('leaves a process whose start time no longer matches (its PID was reused)', async () => {
    const { child, exited } = idleChild();
    try {
      const facts = await info.describe(child.pid ?? 0);
      expect(facts).toBeDefined();
      if (facts === undefined) {
        return;
      }
      expect(await info.terminate({ ...facts, startedAt: '2001-01-01T00:00:00.000Z' })).toBe(
        'mismatch',
      );
      expect(child.exitCode).toBeNull();
    } finally {
      child.kill();
      await exited;
    }
  });

  it('calls a process that has ended gone', async () => {
    const { child, exited } = idleChild();
    child.kill();
    await exited;
    expect(
      await info.terminate({
        pid: child.pid ?? 0,
        parentPid: process.pid,
        exePath: process.execPath,
        commandLine: null,
        startedAt: '2026-10-19T10:00:00.000Z',
      }),
    ).toBe('gone');
  });
});
