import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { BRIDGE_CHANNELS } from './bridge.ts';
import { startShell } from './shell.ts';
import { FAKE_BUILD_ID } from './testing/fakes.ts';
import { fakeInstanceShell, onlyStart } from './testing/fakes-instance.ts';

import type { ShellConfig } from './shell.ts';

const config = (): ShellConfig => ({
  dataDir: join('E:\\', 'scratch', 'instance', 'data'),
  port: 9271,
  explicitPort: true,
  preloadPath: join('E:\\', 'app', 'shell', 'preload.cjs'),
  buildId: FAKE_BUILD_ID,
  acceptDevBuild: true,
  instance: {
    name: 'try-1',
    scale: 1,
    width: 1440,
    height: 900,
    browser: false,
    idleMin: 30,
  },
  agent: { port: 9261, token: 'a'.repeat(64) },
});

describe('startShell as an instance: the shell log', () => {
  it('writes the start and the started API', async () => {
    const { ports, log } = fakeInstanceShell();
    await startShell(ports, config());
    expect(log.messages()).toEqual(['start', 'agent-api-started']);
    expect(log.lines[0]?.fields).toEqual({ instance: 'try-1', port: 9271 });
    expect(log.lines[1]?.fields).toEqual({ port: 9261 });
  });

  it('writes why it stopped: no studio, or an API that cannot start', async () => {
    const lost = fakeInstanceShell();
    lost.health.answer = undefined;
    await startShell(lost.ports, config());
    expect(lost.log.lines.find((line) => line.msg === 'studio-attach-failed')).toMatchObject({
      level: 'error',
    });
    const refused = fakeInstanceShell();
    refused.agent.failWith = 'port 9261 is in use';
    await startShell(refused.ports, config());
    expect(refused.log.lines.find((line) => line.msg === 'agent-api-start-failed')).toMatchObject({
      level: 'error',
      fields: { reason: 'port 9261 is in use' },
    });
  });

  it('keeps the guard against screen capture and writes its change', async () => {
    const { ports, ipc, windows, log } = fakeInstanceShell();
    await startShell(ports, config());
    expect(ipc.invoke(BRIDGE_CHANNELS.captureGuard, 'http://127.0.0.1:9271/app/', true)).toBe(true);
    expect(windows.created[0]?.protections).toEqual([true]);
    expect(log.messages()).toContain('capture-guard');
  });

  it('hands the API the log', async () => {
    const { ports, agent, log } = fakeInstanceShell();
    await startShell(ports, config());
    expect(onlyStart(agent).log).toBe(log);
  });
});
