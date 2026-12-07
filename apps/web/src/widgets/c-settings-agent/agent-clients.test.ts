import { describe, expect, it } from 'vitest';

import { AGENT_CLIENTS, DEFAULT_AGENT_ID, agentClientOf } from './agent-clients.ts';

describe('the picker table', () => {
  it('starts with the generic agent, which is the default, then lists every named agent A to Z', () => {
    expect(AGENT_CLIENTS[0]?.id).toBe('other');
    expect(DEFAULT_AGENT_ID).toBe('other');
    expect(agentClientOf('no-such-agent').id).toBe('other');
    const names = AGENT_CLIENTS.slice(1).map((client) => client.name);
    expect(names).toEqual(
      [...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })),
    );
    expect(new Set(AGENT_CLIENTS.map((client) => client.id)).size).toBe(AGENT_CLIENTS.length);
  });
});
