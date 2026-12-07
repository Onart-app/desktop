import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

import {
  AGENT_HEADER,
  AgentCallSchema,
  CALL_HEADER,
  SPA_CLIENT_NAME,
  SubmitResultSchema,
  callHeader,
} from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { runtimeLayout } from './runtime-layout.ts';
import { clientWith, startAgent, useAgentWorld } from './testing/agent-world.ts';
import { phoneClient } from './testing/phone-client.ts';

import { refusalOf } from './testing/refusal.ts';
import { waitFor } from '@onart/contracts/testing';

import type { AgentHarness } from './testing/agent-world.ts';
import type { AgentCall } from '@onart/contracts';

// The agents' call log: one row per `x-onart-call` id, written by the HTTP layer's interceptor, read by
// `agent.calls`, announced by `agent.call`. Never prompt text.
useAgentWorld();

const TAILNET = 'pc.tailnet.ts.net';
const UUID = '0f8fad5b-d9cb-469f-a165-70867728950e';

/** A client speaking as an agent: its door, its name and the call it is in the middle of. */
const asAgent = (
  h: AgentHarness,
  call: { channel: 'mcp' | 'cli'; action: string; uuid?: string },
  agent: string | null = 'agent:Onart',
) =>
  clientWith(h.studio.url, {
    'x-onart-client': call.channel,
    ...(agent === null ? {} : { [AGENT_HEADER]: agent }),
    [CALL_HEADER]: callHeader({ ...call, uuid: call.uuid ?? UUID }),
  });

const calls = async (h: AgentHarness, limit = 50): Promise<AgentCall[]> =>
  (await h.client.agent.calls({ limit })).calls.map((call) => AgentCallSchema.parse(call));

describe('the call log', () => {
  it('merges the procedures of one call id into one row, newest first', async () => {
    const h = await startAgent();
    const agent = asAgent(h, { channel: 'cli', action: 'run' });
    await agent.projects.list();
    await agent.queue.status();
    await agent.jobs.list({});
    const [row, ...rest] = await calls(h);
    expect(rest).toEqual([]);
    expect(row).toMatchObject({
      id: `cli:run:${UUID}`,
      channel: 'cli',
      agent: 'agent:Onart',
      action: 'run',
      procedures: 3,
      outcome: 'ok',
      turnId: null,
    });
    expect(row?.durationMs).toBe(Date.parse(row?.endedAt ?? '') - Date.parse(row?.startedAt ?? ''));
  });

  it('names the channel, the author and the action from the call header, else from the client (the studio’s own clients log nothing)', async () => {
    const h = await startAgent();
    const header = (channel: 'mcp' | 'cli', action: string, uuid: string): string =>
      callHeader({ channel, action, uuid });
    const asClient = (name: string, extra: Record<string, string> = {}) =>
      clientWith(h.studio.url, { 'x-onart-client': name, ...extra });

    // a call header wins, even from the SPA's client; its author is the agent header or else the client's name
    await asAgent(h, { channel: 'cli', action: 'status', uuid: 'aaaaaaaa-1' }).queue.status();
    await asAgent(h, { channel: 'mcp', action: 'jobs', uuid: 'bbbbbbbb-2' }, null).jobs.list({});
    await asClient(SPA_CLIENT_NAME, {
      [CALL_HEADER]: header('mcp', 'studio', 'dddddddd-4'),
    }).queue.status();
    // no call header: a client that is not the studio's own is a `cli` agent, one row per procedure
    await asClient('curl').queue.status();
    await asClient('curl', { [AGENT_HEADER]: 'agent:Other' }).queue.status();
    // the studio's own clients, and a garbled header, log nothing
    for (const name of [SPA_CLIENT_NAME, 'shell', 'launcher']) {
      await asClient(name).queue.status();
    }
    await asClient(SPA_CLIENT_NAME, { [CALL_HEADER]: 'not a call' }).queue.status();

    const rows = await calls(h);
    expect(rows.map((row) => [row.channel, row.agent, row.action])).toEqual([
      ['cli', 'agent:Other', 'queue.status'],
      ['cli', 'curl', 'queue.status'],
      ['mcp', SPA_CLIENT_NAME, 'studio'],
      ['mcp', 'mcp', 'jobs'],
      ['cli', 'agent:Onart', 'status'],
    ]);
    expect(rows[0]?.seq).toBeGreaterThan(rows[1]?.seq ?? 0);
    expect(rows[0]?.id).not.toBe(rows[1]?.id);
  });

  it('records the latest outcome of a call: the code of an error, and ok again once a retried poll succeeds', async () => {
    const h = await startAgent();
    const agent = asAgent(h, { channel: 'cli', action: 'jobs' });
    expect((await refusalOf(agent.jobs.get({ id: 'job_0000000000' }))).code).toBe('NOT_FOUND');
    expect((await calls(h))[0]).toMatchObject({ outcome: 'NOT_FOUND', procedures: 1 });
    const bad = asAgent(h, { channel: 'cli', action: 'frames', uuid: 'cccccccc-3' });
    expect((await refusalOf(bad.frames.get({ id: 'nonsense' as never }))).code).toBe(
      'INVALID_INPUT',
    );
    expect((await calls(h))[0]).toMatchObject({ outcome: 'INVALID_INPUT' });

    await agent.jobs.list({});
    expect((await calls(h)).find((row) => row.action === 'jobs')).toMatchObject({
      outcome: 'ok',
      procedures: 2,
    });
  });

  it('agent.report puts a failure of the command itself on the row that reads ok, once, and ignores a call with no row, a stranger and a request with no call header', async () => {
    const h = await startAgent();
    const agent = asAgent(h, { channel: 'cli', action: 'run' });
    await agent.projects.list();
    await agent.jobs.list({});
    const seen = h.events('agent.call').length;

    expect(await agent.agent.report({ outcome: 'ENGINE_FAILED' })).toEqual({ recorded: true });

    const rows = await calls(h);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ outcome: 'ENGINE_FAILED', procedures: 2 });
    expect(h.events('agent.call')).toHaveLength(seen + 1);
    expect(h.events('agent.call').at(-1)?.data).toMatchObject({ outcome: 'ENGINE_FAILED' });
    // a second report does not overwrite: the row already holds a failure
    expect(await agent.agent.report({ outcome: 'INTERNAL' })).toEqual({ recorded: false });
    expect((await calls(h))[0]?.outcome).toBe('ENGINE_FAILED');

    // a command that failed before it asked anything has no row
    const early = asAgent(h, { channel: 'cli', action: 'run', uuid: 'dddddddd-4' });
    expect(await early.agent.report({ outcome: 'INVALID_INPUT' })).toEqual({ recorded: false });
    const mine = asAgent(h, { channel: 'cli', action: 'run', uuid: 'eeeeeeee-5' });
    await mine.queue.status();
    const stranger = asAgent(
      h,
      { channel: 'cli', action: 'run', uuid: 'eeeeeeee-5' },
      'agent:other',
    );
    expect(await stranger.agent.report({ outcome: 'INTERNAL' })).toEqual({ recorded: false });
    expect(await h.client.agent.report({ outcome: 'INTERNAL' })).toEqual({ recorded: false });
    expect((await calls(h)).find((row) => row.id.endsWith('eeeeeeee-5'))).toMatchObject({
      outcome: 'ok',
    });
  });

  it('keeps the turn a submit made, and no prompt text anywhere in the database', async () => {
    const h = await startAgent();
    const [sandbox] = await h.client.projects.list();
    if (sandbox === undefined) {
      throw new Error('no sandbox');
    }
    const thread = await h.client.threads.ensure({ projectId: sandbox.id, slug: 'red-scarf' });
    const agent = asAgent(h, { channel: 'mcp', action: 'generate.submit' });
    const result = SubmitResultSchema.parse(
      await agent.generate.submit({
        projectId: sandbox.id,
        threadId: thread.id,
        prompt: 'a very recognisable velvet teapot',
        model: 'stub',
        mode: 'pattern',
        seeds: [1],
      }),
    );
    const [row] = await calls(h);
    expect(row).toMatchObject({ channel: 'mcp', action: 'generate.submit', turnId: result.turnId });
    await waitFor(
      async () =>
        (await agent.jobs.list({ turnId: result.turnId })).every((job) => job.state === 'done'),
      'the job',
    );
    const db = new DatabaseSync(join(h.dataDir, 'studio.db'), { readOnly: true });
    try {
      const everything = JSON.stringify(db.prepare('SELECT * FROM agent_calls').all());
      expect(everything).not.toContain('teapot');
      expect(everything).toContain(result.turnId);
    } finally {
      db.close();
    }
  });

  it('never logs the section’s own reads or the event stream', async () => {
    const h = await startAgent();
    const agent = asAgent(h, { channel: 'cli', action: 'mcp' });
    await agent.agent.status();
    await agent.agent.calls({});
    await agent.agent.skill();
    const stream = await agent.events(undefined, { lastEventId: '0' });
    await stream.return();
    expect(await calls(h)).toEqual([]);
  });

  it('logs a refused PC-only call from another device with its FORBIDDEN, and lets that device read the log', async () => {
    const h = await startAgent({ config: { allowedHosts: [TAILNET] } });
    const phone = phoneClient(h.studio.port, TAILNET);
    await expect(phone.settings.set({ agent: { mcp: { enabled: true } } })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect((await calls(h))[0]).toMatchObject({
      agent: 'phone-test',
      action: 'settings.set',
      outcome: 'FORBIDDEN',
    });
    expect(await h.status()).toMatchObject({ enabled: false, state: 'off' });

    expect((await phone.agent.status()).enabled).toBe(false);
    expect(Array.isArray((await phone.agent.calls({})).calls)).toBe(true);
    expect((await refusalOf(phone.agent.report({ outcome: 'INTERNAL' }))).code).toBe('FORBIDDEN');
  });
});

describe('agent.skill', () => {
  it('answers the text of the onart skill from the repo, also to a phone, and NOT_FOUND in a build that carries no skill file', async () => {
    const h = await startAgent({ config: { allowedHosts: [TAILNET] } });
    const skill = await h.client.agent.skill();
    expect(skill.name).toBe('onart');
    expect(skill.text).toMatch(/^---\nname: onart\n/);
    expect((await phoneClient(h.studio.port, TAILNET).agent.skill()).name).toBe('onart');

    const bare = await startAgent({ layout: { ...runtimeLayout(), skillFile: undefined } });
    expect((await refusalOf(bare.client.agent.skill())).code).toBe('NOT_FOUND');
  });
});
