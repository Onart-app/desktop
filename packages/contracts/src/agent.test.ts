import { describe, expect, it } from 'vitest';

import {
  AGENT_NAME_MAX,
  authorOfName,
  callHeader,
  cleanAgentName,
  parseCallHeader,
} from './agent.ts';

describe('the call header', () => {
  it('reads what it writes', () => {
    const header = {
      channel: 'mcp',
      action: 'generate.submit',
      uuid: '0f8fad5b-d9cb-469f',
    } as const;
    expect(callHeader(header)).toBe('mcp:generate.submit:0f8fad5b-d9cb-469f');
    expect(parseCallHeader(callHeader(header))).toEqual(header);
    expect(parseCallHeader(`  ${callHeader(header)} `)).toEqual(header);
  });

  it('refuses every header that is not a call header', () => {
    for (const value of [
      undefined,
      '',
      'run:0f8fad5b-d9cb',
      'web:run:0f8fad5b-d9cb-469f',
      'cli::0f8fad5b-d9cb-469f',
      'cli:1run:0f8fad5b-d9cb-469f',
      'cli:run:short',
      'cli:run:0f8fad5b d9cb 469f',
      'cli:run:0f8fad5b-d9cb-469f:extra',
      `cli:${'a'.repeat(65)}:0f8fad5b-d9cb-469f`,
    ]) {
      expect(parseCallHeader(value), JSON.stringify(value)).toBeUndefined();
    }
  });

  it('cleans an agent name: control characters out, trimmed, cut', () => {
    expect(cleanAgentName(' agent:\u0007On\nart ')).toBe('agent:Onart');
    expect(cleanAgentName('x'.repeat(200))).toHaveLength(AGENT_NAME_MAX);
    expect(cleanAgentName('  \t ')).toBeUndefined();
    expect(cleanAgentName(undefined)).toBeUndefined();
  });
});

describe('authorOfName', () => {
  it('keeps an agent:<name>, makes a slug of any other name, and has nothing for no usable name', () => {
    expect(authorOfName('agent:fern')).toBe('agent:fern');
    expect(authorOfName('  agent:fern ')).toBe('agent:fern');
    expect(authorOfName('Claude Code')).toBe('agent:claude-code');
    expect(authorOfName('codex_cli v2')).toBe('agent:codex-cli-v2');
    expect(authorOfName('代理')).toBeUndefined();
    expect(authorOfName('---')).toBeUndefined();
    expect(authorOfName('')).toBeUndefined();
    expect(authorOfName(undefined)).toBeUndefined();
  });
});
