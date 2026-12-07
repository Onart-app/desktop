import { SubmitResultSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { startAgent, useAgentWorld } from './testing/agent-world.ts';
import { refusalOf } from './testing/refusal.ts';

import type { AgentHarness } from './testing/agent-world.ts';
import type { GenerationRequest } from '@onart/contracts';

// The user's «Обслуговування»: while it is on, an agent's submits are refused with the user's message.
useAgentWorld();

const submitOf = async (h: AgentHarness): Promise<GenerationRequest> => {
  const [sandbox] = await h.client.projects.list();
  if (sandbox === undefined) {
    throw new Error('no sandbox');
  }
  const thread = await h.client.threads.ensure({ projectId: sandbox.id, slug: 'red-scarf' });
  return {
    projectId: sandbox.id,
    threadId: thread.id,
    prompt: 'a yellow coin',
    model: 'stub',
    mode: 'pattern',
    seeds: [1],
  } satisfies GenerationRequest;
};

const MESSAGE = 'Back at 18:00';

describe('maintenance', () => {
  it('refuses an agent’s submit with the user’s message while on, and takes it when off', async () => {
    const h = await startAgent();
    const request = await submitOf(h);
    await h.lead.settings.set({ agent: { maintenance: { enabled: true, message: MESSAGE } } });

    const refusal = await refusalOf(h.client.generate.submit(request));
    expect(refusal.code).toBe('MAINTENANCE');
    expect(refusal.data).toEqual({ message: MESSAGE });
    expect(await h.client.jobs.list({})).toEqual([]);

    await h.lead.settings.set({ agent: { maintenance: { enabled: false } } });
    expect(SubmitResultSchema.safeParse(await h.client.generate.submit(request)).success).toBe(
      true,
    );
  });

  it('refuses an agent’s post-process too, but not its reads', async () => {
    const h = await startAgent();
    await h.lead.settings.set({ agent: { maintenance: { enabled: true, message: '' } } });

    const refusal = await refusalOf(
      h.client.postprocess.run({ frameId: 'frm_0000000000', kind: 'upscale-2048' }),
    );
    expect(refusal.code).toBe('MAINTENANCE');
    expect(refusal.data).toEqual({ message: '' });
    expect(await h.client.projects.list()).not.toEqual([]);
  });

  it('never refuses the user’s own clients', async () => {
    const h = await startAgent();
    const request = await submitOf(h);
    await h.lead.settings.set({ agent: { maintenance: { enabled: true, message: MESSAGE } } });

    const result = await h.lead.generate.submit(request);
    expect(SubmitResultSchema.safeParse(result).success).toBe(true);
  });

  it('shows in system.status while on, with the message, and not after', async () => {
    const h = await startAgent();
    expect((await h.client.system.status()).maintenance).toBeNull();

    await h.lead.settings.set({ agent: { maintenance: { enabled: true, message: MESSAGE } } });
    expect((await h.client.system.status()).maintenance).toEqual({ message: MESSAGE });

    await h.lead.settings.set({ agent: { maintenance: { enabled: false } } });
    expect((await h.client.system.status()).maintenance).toBeNull();
  });

  it('keeps the switch when only the message changes, and writes the file', async () => {
    const h = await startAgent();
    await h.lead.settings.set({ agent: { maintenance: { enabled: true } } });
    const result = await h.lead.settings.set({ agent: { maintenance: { message: MESSAGE } } });

    expect(result.agent?.maintenance).toEqual({ enabled: true, message: MESSAGE });
    expect((await h.lead.settings.get()).agent).toEqual({
      mcp: { enabled: false, port: 9243 },
      maintenance: { enabled: true, message: MESSAGE },
    });
    expect(JSON.parse(h.configText())).toMatchObject({
      agent: { maintenance: { enabled: true, message: MESSAGE } },
    });
  });
});
