import { describe, expect, it } from 'vitest';

import { agentAllowed, agentFlagsProblem } from './agent-gate.ts';

import type { ShellArgs } from './args.ts';

const PLAIN: ShellArgs = {
  dataDir: undefined,
  port: undefined,
  agentPort: undefined,
  instance: undefined,
  hmr: undefined,
};
const LEAD: ShellArgs = { ...PLAIN, agentPort: 9260 };
const INSTANCE: ShellArgs = {
  ...PLAIN,
  agentPort: 9261,
  instance: { name: 'a', scale: 1, width: 1440, height: 900, browser: false, idleMin: 30 },
};

describe('agent gate', () => {
  it('allows the agent flags only in a dev shell that is not packaged (two locks)', () => {
    expect(agentAllowed({ dev: true, packaged: false })).toBe(true);
    expect(agentAllowed({ dev: true, packaged: true })).toBe(false);
    expect(agentAllowed({ dev: false, packaged: false })).toBe(false);
    expect(agentAllowed({ dev: false, packaged: true })).toBe(false);
  });

  it.each([LEAD, INSTANCE])('refuses the agent flags in a release or installed shell', (args) => {
    expect(agentFlagsProblem(args, { dev: false, packaged: false })).toContain('dev shell');
    expect(agentFlagsProblem(args, { dev: false, packaged: true })).toContain('dev shell');
    expect(agentFlagsProblem(args, { dev: true, packaged: true })).toContain('dev shell');
    expect(agentFlagsProblem(args, { dev: true, packaged: false })).toBeUndefined();
  });

  it('has nothing to say about a shell given no agent flag', () => {
    expect(agentFlagsProblem(PLAIN, { dev: false, packaged: true })).toBeUndefined();
  });
});
