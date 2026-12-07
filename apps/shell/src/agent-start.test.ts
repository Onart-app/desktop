import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { AGENT_ARGUMENT } from './bridge.ts';
import {
  agentArguments,
  agentConfigOf,
  ownerTokenFile,
  problemFile,
  startAgent,
  tokenFile,
  writeProblem,
} from './agent-start.ts';
import { fakeWindow } from './testing/fakes-window.ts';
import { fakeFiles } from './testing/fakes-folder.ts';
import { fakeAgentHost, onlyStart } from './testing/fakes-instance.ts';

import type { AgentStartInput } from './agent-start.ts';

const DATA = join('E:\\', 'scratch', 'data');
const TOKEN = 'b'.repeat(64);

const input = (
  overrides: Partial<AgentStartInput> = {},
): AgentStartInput & {
  host: ReturnType<typeof fakeAgentHost>;
  files: ReturnType<typeof fakeFiles>;
} => {
  const host = fakeAgentHost();
  const files = fakeFiles();
  return {
    host,
    files,
    agent: { port: 9260 },
    instance: undefined,
    dataDir: DATA,
    build: 'dev',
    window: fakeWindow({
      title: 't',
      width: 1,
      height: 1,
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
        webviewTag: false,
        allowRunningInsecureContent: false,
      },
    }),
    studioUrl: () => 'http://127.0.0.1:9240',
    quit: () => undefined,
    ...overrides,
  } as never;
};

describe('startAgent', () => {
  it('starts nothing without a host or without a config', async () => {
    expect((await startAgent(input({ host: undefined }))).kind).toBe('off');
    expect((await startAgent(input({ agent: undefined }))).kind).toBe('off');
  });

  it('gives the user’s window slot 0, the tier lead, and a token and an owner token of its own, each in its file', async () => {
    const given = input();
    const started = await startAgent(given);
    expect(started.kind).toBe('on');
    const token = given.files.texts.get(tokenFile(DATA));
    const ownerToken = given.files.texts.get(ownerTokenFile(DATA));
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(ownerToken).toMatch(/^[0-9a-f]{64}$/);
    expect(ownerToken).not.toBe(token);
    expect(onlyStart(given.host)).toMatchObject({
      port: 9260,
      tier: 'lead',
      name: 'lead',
      slot: 0,
      token,
      ownerToken,
    });
    expect(ownerTokenFile(DATA)).toBe(join(DATA, 'shell', 'agent', 'owner-token'));
  });

  it('makes its own token even when the environment held one, and new ones at each start', async () => {
    const first = input({ agent: { port: 9260, token: TOKEN } });
    await startAgent(first);
    const written = first.files.texts.get(tokenFile(DATA));
    expect(written).toMatch(/^[0-9a-f]{64}$/);
    expect(written).not.toBe(TOKEN);
    const second = input();
    await startAgent(second);
    expect(second.files.texts.get(tokenFile(DATA))).not.toBe(written);
  });

  it('an instance uses the broker’s token and writes none', async () => {
    const instance = { name: 'x', scale: 1, width: 1, height: 1, browser: false, idleMin: 1 };
    const given = input({ agent: { port: 9263, token: TOKEN }, instance });
    await startAgent(given);
    expect(onlyStart(given.host)).toMatchObject({
      tier: 'agent',
      slot: 3,
      name: 'x',
      token: TOKEN,
    });
    expect(given.files.texts.size).toBe(0);
    expect(onlyStart(given.host)).not.toHaveProperty('ownerToken');
  });

  it('an instance without a token fails, and never invents one', async () => {
    const instance = { name: 'x', scale: 1, width: 1, height: 1, browser: false, idleMin: 1 };
    const given = input({ agent: { port: 9263 }, instance });
    expect(await startAgent(given)).toMatchObject({ kind: 'failed' });
    expect(given.host.started).toEqual([]);
  });

  it('reports a host that refuses as failed, with its message', async () => {
    const given = input();
    given.host.failWith = 'EADDRINUSE';
    expect(await startAgent(given)).toEqual({ kind: 'failed', message: 'EADDRINUSE' });
  });

  it('reports a token file that cannot be written as failed', async () => {
    const given = input();
    given.files.writeFails = true;
    expect(await startAgent(given)).toMatchObject({ kind: 'failed' });
  });
});

describe('writeProblem', () => {
  it('leaves the reason under the data dir’s shell folder', async () => {
    const files = fakeFiles();
    await writeProblem(files, DATA, 'why');
    expect(files.texts.get(problemFile(DATA))).toBe('why\n');
    expect(problemFile(DATA).startsWith(join(DATA, 'shell'))).toBe(true);
  });

  it('never throws', async () => {
    const files = fakeFiles();
    files.makeFails = true;
    await expect(writeProblem(files, DATA, 'why')).resolves.toBeUndefined();
  });
});

describe('agentConfigOf', () => {
  it('is empty without the flag', () => {
    expect(agentConfigOf(undefined, { token: TOKEN })).toEqual({});
  });

  it('carries the port and the token that was in the environment, if any', () => {
    expect(agentConfigOf(9261, undefined)).toEqual({ agent: { port: 9261 } });
    expect(agentConfigOf(9260, { token: undefined })).toEqual({ agent: { port: 9260 } });
    expect(agentConfigOf(9260, { token: TOKEN })).toEqual({ agent: { port: 9260, token: TOKEN } });
  });
});

describe('agentArguments', () => {
  it('is the preload’s flag when the shell has a host and a config, and nothing otherwise', () => {
    const host = fakeAgentHost();
    expect(agentArguments(host, { port: 9260 })).toEqual({ additionalArguments: [AGENT_ARGUMENT] });
    expect(agentArguments(undefined, { port: 9260 })).toEqual({});
    expect(agentArguments(host, undefined)).toEqual({});
  });
});
