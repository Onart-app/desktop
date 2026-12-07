import { describe, expect, it } from 'vitest';

import { MCP_PORT_BUSY_EXIT } from '@onart/contracts';

import {
  makeAgentSteppedTime,
  makeFakeMcp,
  makeFakeProcessInfo,
  settle,
} from '../../testing/index.ts';
import { makeMcpSupervisor } from './mcp-supervisor.ts';

import type { FakeMcpStep } from '../testing/fake-mcp.ts';
import type { McpSwitch } from './mcp-supervisor.ts';

const EXE = 'E:\\MyStudio\\node_modules\\.bin\\node.exe';

/** A supervisor over the fake machine; `world.config` is the live settings a test edits. */
const makeWorld = (
  script: FakeMcpStep[] = [],
  options: { exitOnStdinClose?: boolean; slow?: boolean } = {},
) => {
  const info = makeFakeProcessInfo();
  const mcp = makeFakeMcp({
    table: info,
    script,
    ...(options.exitOnStdinClose === undefined
      ? {}
      : { exitOnStdinClose: options.exitOnStdinClose }),
  });
  const time = makeAgentSteppedTime();
  const config: { current: McpSwitch; launches: boolean } = {
    current: { enabled: true, port: 9243 },
    launches: true,
  };
  const changes: string[] = [];
  const errors: unknown[] = [];
  const supervisor = makeMcpSupervisor({
    launcher: mcp.launcher,
    probe: mcp.probe,
    records: mcp.records,
    info,
    clock: time.clock,
    sleep: async (ms) => {
      if (options.slow === true) {
        await new Promise((resolve) => setImmediate(resolve)); // time stands still while a test acts on a waiting start
      } else {
        await time.sleep(ms);
      }
    },
    config: () => config.current,
    launch: (port) =>
      config.launches
        ? {
            exe: EXE,
            args: ['cli/main.ts', 'mcp', '--http', '--port', String(port)],
            env: { ONART_URL: 'http://127.0.0.1:9240' },
            logFile: 'E:\\data\\logs\\mcp.log',
          }
        : undefined,
    onChange: () => {
      const status = supervisor.status();
      changes.push(`${status.state}:${status.reason ?? ''}`);
    },
    onError: (error) => errors.push(error),
  });
  return { info, mcp, config, supervisor, changes, errors };
};

describe('the MCP supervisor', () => {
  it('stays off while the switch is off and spawns nothing', async () => {
    const world = makeWorld();
    world.config.current = { enabled: false, port: 9243 };
    await world.supervisor.boot();
    expect(world.supervisor.status()).toEqual({
      enabled: false,
      state: 'off',
      port: 9243,
      url: 'http://127.0.0.1:9243/mcp',
    });
    expect(world.mcp.runs).toHaveLength(0);
  });

  it('publishes a port moved while the switch is off, once, and none when the stop itself moved the state', async () => {
    const world = makeWorld();
    world.config.current = { enabled: false, port: 9243 };
    await world.supervisor.boot();
    const before = world.changes.length;
    world.config.current = { enabled: false, port: 9300 };
    await world.supervisor.apply();
    expect(world.changes.length).toBe(before + 1);
    expect(world.supervisor.status()).toMatchObject({ state: 'off', port: 9300 });
    expect(world.supervisor.status().url).toBe('http://127.0.0.1:9300/mcp');
    const live = makeWorld();
    await live.supervisor.boot();
    const count = live.changes.length;
    live.config.current = { enabled: false, port: 9243 };
    await live.supervisor.apply();
    expect(live.changes.length - count).toBe(1); // 'stop' only: no duplicate
  });

  it('starts when the switch is on, records the process and reports listening', async () => {
    const world = makeWorld();
    await world.supervisor.boot();
    expect(world.supervisor.status()).toMatchObject({
      enabled: true,
      state: 'listening',
      port: 9243,
    });
    expect(world.mcp.runs).toHaveLength(1);
    expect(world.mcp.runs[0]?.launch.args.slice(-4)).toEqual(['mcp', '--http', '--port', '9243']);
    expect(world.mcp.records.current).toMatchObject({ pid: 4000, port: 9243 });
    expect(world.changes).toContain('starting:');
    expect(world.changes.at(-1)).toBe('listening:');
  });

  it('applies the switch live: off ends the process by its stdin and clears the record, on starts it again', async () => {
    const world = makeWorld();
    await world.supervisor.boot();
    world.config.current = { enabled: false, port: 9243 };
    await world.supervisor.apply();
    expect(world.supervisor.status().state).toBe('off');
    expect(world.mcp.runs[0]).toMatchObject({ stdinClosed: true, alive: false });
    expect(world.info.terminated).toEqual([]);
    expect(world.mcp.records.current).toBeUndefined();
    world.config.current = { enabled: true, port: 9243 };
    await world.supervisor.apply();
    expect(world.supervisor.status().state).toBe('listening');
    expect(world.mcp.runs).toHaveLength(2);
  });

  it('moves to a new port with a new process and ends the old one', async () => {
    const world = makeWorld();
    await world.supervisor.boot();
    world.config.current = { enabled: true, port: 9300 };
    await world.supervisor.apply();
    expect(world.mcp.runs.map((run) => [run.port, run.alive])).toEqual([
      [9243, false],
      [9300, true],
    ]);
    expect(world.supervisor.status()).toMatchObject({ state: 'listening', port: 9300 });
  });

  it('never says it listens on the new port while the old process is still the one up', async () => {
    const world = makeWorld();
    await world.supervisor.boot();
    world.config.current = { enabled: true, port: 9300 };
    expect(world.supervisor.status()).toMatchObject({ state: 'starting', port: 9300 });
    const moving = world.supervisor.apply();
    expect(world.supervisor.status()).toMatchObject({ state: 'starting', port: 9300 });
    await moving;
    expect(world.supervisor.status()).toMatchObject({ state: 'listening', port: 9300 });
  });

  it('restarts the process under the launch now in force, and only while the switch is on', async () => {
    const world = makeWorld();
    await world.supervisor.boot();
    await world.supervisor.restart();
    expect(world.mcp.runs).toHaveLength(2);
    expect(world.supervisor.status()).toMatchObject({ state: 'listening', port: 9243 });

    world.config.current = { enabled: false, port: 9243 };
    await world.supervisor.apply();
    await world.supervisor.restart();
    expect(world.mcp.runs).toHaveLength(2);
    expect(world.supervisor.status().state).toBe('off');
  });

  it('does nothing when applied again with nothing changed', async () => {
    const world = makeWorld();
    await world.supervisor.boot();
    await world.supervisor.apply();
    await world.supervisor.apply();
    expect(world.mcp.runs).toHaveLength(1);
  });

  it('fails with port-busy when another program holds the port, keeps the switch on and never touches the owner', async () => {
    const world = makeWorld();
    world.info.add(
      { pid: 777, parentPid: 1, exePath: 'C:\\x\\other.exe', commandLine: 'other', startedAt: 't' },
      9243,
    );
    await world.supervisor.boot();
    expect(world.supervisor.status()).toMatchObject({
      enabled: true,
      state: 'failed',
      reason: 'port-busy',
    });
    expect(world.mcp.runs).toHaveLength(0);
    expect(world.info.terminated).toEqual([]);
    await world.supervisor.apply(); // a look at the same settings does not retry
    expect(world.supervisor.status().state).toBe('failed');
    // freeing the port and moving the switch off and on is the retry
    world.info.remove(777);
    world.config.current = { enabled: false, port: 9243 };
    await world.supervisor.apply();
    world.config.current = { enabled: true, port: 9243 };
    await world.supervisor.apply();
    expect(world.supervisor.status().state).toBe('listening');
  });

  it('judges a taken port by a connection, never by a process-table query (seconds of PowerShell)', async () => {
    const world = makeWorld();
    world.info.portOwner = () => Promise.reject(new Error('a start asked the process table'));
    world.info.add(
      { pid: 777, parentPid: 1, exePath: 'C:\\x\\other.exe', commandLine: 'other', startedAt: 't' },
      9243,
    );
    await world.supervisor.boot();
    expect(world.supervisor.status()).toMatchObject({ state: 'failed', reason: 'port-busy' });
    world.info.remove(777);
    expect(await world.supervisor.retry()).toMatchObject({ state: 'listening' });
    expect(world.errors).toEqual([]);
  });

  it('retry() forgets a sticky failure and starts afresh, once the cause is gone', async () => {
    const world = makeWorld();
    world.info.add(
      { pid: 777, parentPid: 1, exePath: 'C:\\x\\other.exe', commandLine: 'other', startedAt: 't' },
      9243,
    );
    await world.supervisor.boot();
    expect(world.supervisor.status()).toMatchObject({ state: 'failed', reason: 'port-busy' });

    // the port is still held: the try fails again, with the same word, and nothing foreign is touched
    expect(await world.supervisor.retry()).toMatchObject({ state: 'failed', reason: 'port-busy' });
    expect(world.info.terminated).toEqual([]);

    world.info.remove(777);
    expect(await world.supervisor.retry()).toMatchObject({ enabled: true, state: 'listening' });
    expect(world.mcp.runs).toHaveLength(1);
  });

  it('retry() leaves a server that is off or listening alone, so a double press restarts nothing', async () => {
    const world = makeWorld();
    world.config.current = { enabled: false, port: 9243 };
    await world.supervisor.boot();
    expect(await world.supervisor.retry()).toMatchObject({ enabled: false, state: 'off' });
    expect(world.mcp.runs).toHaveLength(0);

    world.config.current = { enabled: true, port: 9243 };
    await world.supervisor.apply();
    const run = world.mcp.runs[0];
    expect(await world.supervisor.retry()).toMatchObject({ state: 'listening' });
    expect(world.mcp.runs).toHaveLength(1);
    expect(run?.alive).toBe(true);
  });

  it('retry() during a start leaves that start alone, so the state never says starting with nothing running', async () => {
    const world = makeWorld(['silent'], { slow: true });
    const booting = world.supervisor.boot();
    await settle();
    expect(world.supervisor.status().state).toBe('starting');

    const pressed = world.supervisor.retry();
    await settle();
    expect(world.supervisor.status().state).toBe('starting');
    expect(world.mcp.runs).toHaveLength(1);
    expect(world.mcp.runs[0]?.alive).toBe(true);

    world.config.current = { enabled: false, port: 9243 };
    await Promise.all([booting, world.supervisor.apply(), pressed]);
    expect(world.supervisor.status().state).toBe('off');
  });

  it('retry() gets a server that failed to start (not-ready, no-cli) a new start', async () => {
    const world = makeWorld(['silent']);
    await world.supervisor.boot();
    expect(world.supervisor.status()).toMatchObject({ state: 'failed', reason: 'not-ready' });
    expect(await world.supervisor.retry()).toMatchObject({ state: 'listening' });
    expect(world.mcp.runs).toHaveLength(2);

    const none = makeWorld();
    none.config.launches = false;
    await none.supervisor.boot();
    none.config.launches = true;
    expect(await none.supervisor.retry()).toMatchObject({ state: 'listening' });
  });

  it('reads the exit code of a taken port as port-busy, not as a crash', async () => {
    const world = makeWorld([{ exit: MCP_PORT_BUSY_EXIT }]);
    await world.supervisor.boot();
    expect(world.supervisor.status()).toMatchObject({ state: 'failed', reason: 'port-busy' });
    expect(world.mcp.runs).toHaveLength(1);
    expect(world.mcp.records.current).toBeUndefined();
  });

  it('is failed with no-cli when the studio has nothing to run', async () => {
    const world = makeWorld();
    world.config.launches = false;
    await world.supervisor.boot();
    expect(world.supervisor.status()).toMatchObject({ state: 'failed', reason: 'no-cli' });
    expect(world.mcp.runs).toHaveLength(0);
  });

  it('fails with not-ready when the port never answers, and ends the process it started', async () => {
    const world = makeWorld(['silent']);
    await world.supervisor.boot();
    expect(world.supervisor.status()).toMatchObject({ state: 'failed', reason: 'not-ready' });
    expect(world.mcp.runs[0]?.alive).toBe(false);
    expect(world.mcp.records.current).toBeUndefined();
  });

  it('is failed with other when the process cannot be spawned', async () => {
    const world = makeWorld();
    const broken = makeMcpSupervisor({
      ...{
        launcher: { start: () => Promise.reject(new Error('no such file')) },
        probe: world.mcp.probe,
        records: world.mcp.records,
        info: world.info,
        clock: makeAgentSteppedTime().clock,
        sleep: () => Promise.resolve(),
        config: () => ({ enabled: true, port: 9243 }),
        launch: () => ({ exe: EXE, args: [], env: {}, logFile: 'x' }),
        onChange: () => undefined,
        onError: (error: unknown) => world.errors.push(error),
      },
    });
    await broken.boot();
    expect(broken.status()).toMatchObject({ state: 'failed', reason: 'other' });
    expect(world.errors).toHaveLength(1);
  });

  it('restarts a crashed server after a back-off, and is failed with crashed at the third exit in ten minutes', async () => {
    const world = makeWorld();
    await world.supervisor.boot();
    world.mcp.runs[0]?.exit(1);
    await world.supervisor.settled();
    await new Promise((resolve) => setImmediate(resolve));
    await world.supervisor.settled();
    expect(world.mcp.runs).toHaveLength(2);
    expect(world.supervisor.status().state).toBe('listening');
    world.mcp.runs[1]?.exit(1);
    await new Promise((resolve) => setImmediate(resolve));
    await world.supervisor.settled();
    await new Promise((resolve) => setImmediate(resolve));
    await world.supervisor.settled();
    expect(world.mcp.runs).toHaveLength(3);
    world.mcp.runs[2]?.exit(1);
    await new Promise((resolve) => setImmediate(resolve));
    await world.supervisor.settled();
    expect(world.supervisor.status()).toMatchObject({ state: 'failed', reason: 'crashed' });
    expect(world.mcp.runs).toHaveLength(3);
  });

  it('cuts a start short when the switch goes off meanwhile', async () => {
    const world = makeWorld(['silent'], { slow: true });
    const booting = world.supervisor.boot();
    await settle();
    expect(world.mcp.runs).toHaveLength(1);
    world.config.current = { enabled: false, port: 9243 };
    const applying = world.supervisor.apply();
    await Promise.all([booting, applying]);
    expect(world.changes).not.toContain('failed:not-ready');
    expect(world.supervisor.status().state).toBe('off');
    expect(world.mcp.runs[0]?.alive).toBe(false);
  });

  it('ends a process that ignores its closed stdin by a verified kill', async () => {
    const world = makeWorld([], { exitOnStdinClose: false });
    await world.supervisor.boot();
    await world.supervisor.stop();
    expect(world.supervisor.status().state).toBe('off');
    expect(world.info.terminated).toEqual([4000]);
    expect(world.mcp.runs[0]?.alive).toBe(false);
    expect(world.mcp.records.current).toBeUndefined();
  });

  it('keeps the record and refuses to start beside a process it cannot end', async () => {
    const world = makeWorld([], { exitOnStdinClose: false });
    await world.supervisor.boot();
    const stubborn = world.info.terminate.bind(world.info);
    world.info.terminate = () => Promise.reject(new Error('access denied'));
    await world.supervisor.stop();
    expect(world.mcp.records.current).toMatchObject({ pid: 4000 });
    expect(world.errors).toHaveLength(1);
    world.config.current = { enabled: true, port: 9243 };
    await world.supervisor.apply();
    expect(world.supervisor.status()).toMatchObject({ state: 'failed', reason: 'other' });
    expect(world.mcp.runs).toHaveLength(1);
    world.info.terminate = stubborn; // the process can be ended now: the next start ends it first
    world.config.current = { enabled: false, port: 9243 };
    await world.supervisor.apply();
    world.config.current = { enabled: true, port: 9243 };
    await world.supervisor.apply();
    expect(world.supervisor.status().state).toBe('listening');
    expect(world.mcp.runs).toHaveLength(2);
  });

  it('ends a process a crashed studio recorded at boot; one it cannot end stays stuck, so the first start retries the kill and starts no second server', async () => {
    const facts = {
      pid: 555,
      parentPid: 1,
      exePath: EXE,
      commandLine: 'node mcp --http',
      startedAt: '2026-10-19T09:00:00.000Z',
    };
    const recorded = async () => {
      const world = makeWorld();
      world.info.add(facts, 9243);
      await world.mcp.records.write({ pid: 555, facts, port: 9243, startedAt: facts.startedAt });
      world.config.current = { enabled: false, port: 9243 };
      return world;
    };
    const ended = await recorded();
    await ended.supervisor.boot();
    expect(ended.info.terminated).toEqual([555]);
    expect(ended.mcp.records.current).toBeUndefined();

    const world = await recorded();
    const working = world.info.terminate.bind(world.info);
    world.info.terminate = () => Promise.reject(new Error('access denied'));
    await world.supervisor.boot();
    expect(world.mcp.records.current).toMatchObject({ pid: 555 });
    world.config.current = { enabled: true, port: 9243 };
    await world.supervisor.apply();
    expect(world.supervisor.status()).toMatchObject({ state: 'failed', reason: 'other' });
    expect(world.mcp.runs).toHaveLength(0);
    world.info.terminate = working;
    expect(await world.supervisor.retry()).toMatchObject({ state: 'listening' });
    expect(world.info.terminated).toEqual([555]);
    expect(world.mcp.runs).toHaveLength(1);
  });

  it('only reaps with reap(): an enabled switch starts nothing until apply()', async () => {
    const world = makeWorld();
    await world.supervisor.reap();
    expect(world.mcp.runs).toHaveLength(0);
    expect(world.supervisor.status().state).toBe('off');
    await world.supervisor.apply();
    expect(world.supervisor.status().state).toBe('listening');
  });
});
