import {
  CLIENT_HEADER,
  CONFIRMED_HEADER,
  CONFIRMED_VALUE,
  USER_CLIENT_NAMES,
} from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { clientWith, startAgent, useAgentWorld } from './testing/agent-world.ts';
import { refusalOf } from './testing/refusal.ts';

// Every client but the user's own (`web`, `shell`, `launcher`) is refused what is the user's.
useAgentWorld();

describe('the agent guard', () => {
  it("answers a caller that is not the user's, by any name, the anonymous procedures as procedures nobody has, and refuses a user-only one with the reason", async () => {
    const h = await startAgent();
    const answer = async (door: string, path: string) => {
      const response = await fetch(`${h.studio.url}/rpc/${path}`, {
        method: 'POST',
        headers: { [CLIENT_HEADER]: door, 'content-type': 'application/json' },
        body: JSON.stringify({ json: null }),
      });
      return `${String(response.status)} ${await response.text()}`;
    };
    for (const door of ['cli', 'mcp', 'curl', 'CLI', 'WEB']) {
      for (const name of ['start', 'status', 'end']) {
        const hidden = await answer(door, `anonymous/${name}`);
        const nobody = await answer(door, `nobody/${name}`);
        expect(hidden.startsWith('404 ')).toBe(true);
        expect(hidden.replaceAll('anonymous', '<name>')).toBe(
          nobody.replaceAll('nobody', '<name>'),
        );
      }
      const refusal = await refusalOf(
        clientWith(h.studio.url, { [CLIENT_HEADER]: door }).frames.dragFile({
          id: 'frm_0000000000',
        }),
      );
      expect(refusal.code).toBe('FORBIDDEN');
      expect(refusal.data).toEqual({ procedure: 'frames.dragFile' });
    }
    for (const own of USER_CLIENT_NAMES) {
      const lead = clientWith(h.studio.url, { [CLIENT_HEADER]: own });
      expect(await lead.anonymous.status(), own).toMatchObject({ active: false });
    }
  });

  it('opens the MCP switch and every settings section to an agent', async () => {
    const h = await startAgent();
    expect(await h.client.agent.retry()).toMatchObject({ enabled: false });
    const set = await h.client.settings.set({
      agent: { maintenance: { enabled: true, message: 'x' } },
    });
    expect(set.agent?.maintenance).toEqual({ enabled: true, message: 'x' });
    expect((await h.client.settings.set({ llm: { temperature: 0.4 } })).llm.temperature).toBe(0.4);
  });

  it("asks an agent for the user's word before an act with no way back, and never asks the user", async () => {
    const h = await startAgent();
    const bare = await refusalOf(h.client.queue.clear());
    expect(bare.code).toBe('CONFIRM_NEEDED');
    expect(bare.data).toEqual({ procedure: 'queue.clear' });
    const asked = await refusalOf(h.client.projects.delete({ id: 'prj_zzzzzzzzzz', purge: true }));
    expect(asked.code).toBe('CONFIRM_NEEDED');
    // the trash is recoverable: no word, so the call reaches the use case
    expect((await refusalOf(h.client.projects.delete({ id: 'prj_zzzzzzzzzz' }))).code).toBe(
      'NOT_FOUND',
    );
    const said = clientWith(h.studio.url, { [CONFIRMED_HEADER]: CONFIRMED_VALUE });
    expect(await said.queue.clear()).toEqual({ turns: [] });
    expect(await h.lead.queue.clear()).toEqual({ turns: [] });
  });
});
