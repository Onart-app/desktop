import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { makeMemoryUserPath } from '@onart/core/testing';
import { waitFor } from '@onart/contracts/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runtimeLayout } from './runtime-layout.ts';
import { startAgent, useAgentWorld } from './testing/agent-world.ts';

import type { AgentHarness } from './testing/agent-world.ts';

// The `onart` command's registration as the section sees it: a studio with a user PATH writes the launchers and the
// PATH entry once and says so in `agent.status` and an `agent.mcp` event; one without (every test's and agent's studio) says nothing.
useAgentWorld();

let commandDir: string;
beforeEach(async () => {
  commandDir = join(await mkdtemp(join(tmpdir(), 'onart-command-')), 'cmd');
});
afterEach(async () => {
  await rm(join(commandDir, '..'), { recursive: true, force: true });
});

const commandOf = async (h: AgentHarness): Promise<string | undefined> =>
  (await h.status()).paths?.command;

describe('the onart command at the studio start', () => {
  it('writes the launchers, puts their folder on the PATH once and tells the open section', async () => {
    const userPath = makeMemoryUserPath('%USERPROFILE%\\bin;C:\\Tools');
    const h = await startAgent({
      realMcp: { userPath },
      layout: { ...runtimeLayout(), commandDir },
    });
    await waitFor(async () => (await commandOf(h)) === 'registered', 'the registration');
    expect(userPath.text).toBe(`${commandDir};%USERPROFILE%\\bin;C:\\Tools`);
    expect(existsSync(join(commandDir, 'onart.cmd'))).toBe(true);
    expect(existsSync(join(commandDir, 'onart'))).toBe(true);
    expect(h.events('agent.mcp').length).toBeGreaterThan(0);
  });

  it('says `failed` when the registry refuses, and leaves the studio running', async () => {
    const userPath = makeMemoryUserPath('C:\\Tools');
    userPath.failure = new Error('registry is locked');
    const h = await startAgent({
      realMcp: { userPath },
      layout: { ...runtimeLayout(), commandDir },
    });
    await waitFor(async () => (await commandOf(h)) === 'failed', 'the failure');
    expect(userPath.text).toBe('C:\\Tools');
  });

  it('does nothing in a studio that has no user PATH', async () => {
    const h = await startAgent({ layout: { ...runtimeLayout(), commandDir } });
    expect(await commandOf(h)).toBe('none');
    expect(existsSync(commandDir)).toBe(false);
  });

  it('touches no PATH in a studio with no command folder, as a worktree has none', async () => {
    const userPath = makeMemoryUserPath('C:\\Tools');
    const h = await startAgent({
      realMcp: { userPath },
      layout: { ...runtimeLayout(), commandDir: undefined },
    });
    expect(await commandOf(h)).toBe('none');
    expect(userPath.writes).toEqual([]);
  });
});
