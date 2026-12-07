import { parseCallHeader } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { actionName, callIdentity } from './call-identity.ts';

describe('actionName', () => {
  it.each([
    ['run', 'run'],
    ['project.add', 'project.add'],
    ['wait-picks', 'wait-picks'],
    ['jobs wait', 'jobs-wait'],
    ['9lives', 'x9lives'],
    ['', 'call'],
    ['é', 'x-'],
  ])('turns %j into %j', (raw, expected) => {
    expect(actionName(raw)).toBe(expected);
  });

  it('cuts at 64 characters, still a name the header accepts', () => {
    const cut = actionName('a'.repeat(100));
    expect(cut).toHaveLength(64);
    expect(
      parseCallHeader(callIdentity('cli', 'a'.repeat(100), undefined, 'abcdef12').call),
    ).toBeDefined();
  });
});

describe('callIdentity', () => {
  it('writes the call header the studio reads and the cleaned agent name', () => {
    const identity = callIdentity('mcp', 'jobs.wait', ' agent:\u0007fern ', '0f8fad5b-d9cb-469f');
    expect(identity).toEqual({ agent: 'agent:fern', call: 'mcp:jobs.wait:0f8fad5b-d9cb-469f' });
    expect(parseCallHeader(identity.call)).toEqual({
      channel: 'mcp',
      action: 'jobs.wait',
      uuid: '0f8fad5b-d9cb-469f',
    });
  });

  it('has no agent for a blank name, and a fresh id per identity', () => {
    const first = callIdentity('cli', 'run', '  ');
    const second = callIdentity('cli', 'run');
    expect(first).not.toHaveProperty('agent');
    expect(parseCallHeader(first.call)?.uuid).not.toBe(parseCallHeader(second.call)?.uuid);
  });
});
