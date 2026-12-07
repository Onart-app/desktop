import { describe, expect, it } from 'vitest';

import { agentPathsOf } from './agent-skill.ts';

const layout = {
  cliMain: 'E:\\Studio\\apps\\cli\\src\\main.ts',
  nodeExe: 'E:\\Studio\\node.exe',
  skillFile: 'E:\\Studio\\.claude\\skills\\onart\\SKILL.md',
};

describe('agentPathsOf', () => {
  it('gives the absolute command that stands in for onart, the registration and the skill file', () => {
    expect(agentPathsOf(layout, 'failed')).toEqual({
      cli: 'E:\\Studio\\node.exe E:\\Studio\\apps\\cli\\src\\main.ts',
      command: 'failed',
      skill: 'E:\\Studio\\.claude\\skills\\onart\\SKILL.md',
    });
  });

  it('quotes a path with a space, leaves the skill out of a build without one, and gives nothing without a CLI', () => {
    const spaced = agentPathsOf(
      { ...layout, nodeExe: 'E:\\Program Files\\node.exe', skillFile: undefined },
      'registered',
    );
    expect(spaced?.cli).toBe('"E:\\Program Files\\node.exe" E:\\Studio\\apps\\cli\\src\\main.ts');
    expect(spaced).not.toHaveProperty('skill');
    expect(agentPathsOf({ ...layout, cliMain: undefined }, 'none')).toBeUndefined();
  });
});
