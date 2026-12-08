import { describe, expect, it } from 'vitest';

import { preflightProblemsOf, presenceStateOf } from './environment.ts';

const SHA = 'a'.repeat(64);

describe('preflight problems', () => {
  const problems = [
    { kind: 'tool-missing', tool: 'uv' },
    { kind: 'tool-old', tool: 'uv', minimum: '0.11.0' },
    { kind: 'space', drive: 'E:', needGb: 4 },
    { kind: 'place' },
    { kind: 'resources' },
    { kind: 'long', path: 'D:\\Studio\\engines\\comfy', max: 100 },
  ];

  it('reads the typed list out of error details and drops what it does not know', () => {
    expect(preflightProblemsOf({ problems })).toEqual(problems);
    expect(preflightProblemsOf({ problems: [...problems, { kind: 'new' }, 'prose'] })).toEqual(
      problems,
    );
    for (const details of [undefined, null, 'x', {}, { problems: 'x' }]) {
      expect(preflightProblemsOf(details)).toEqual([]);
    }
  });
});

describe('presenceStateOf', () => {
  it('reads a failed run that left its install record as an installed engine, and every other status as its own state', () => {
    const failed = { state: 'failed', reason: 'x' } as const;
    expect(presenceStateOf(failed)).toBe('failed');
    expect(presenceStateOf({ ...failed, version: 'v0.40.0', retry: 'sync' })).toBe('installed');
    expect(presenceStateOf({ state: 'not-installed' })).toBe('not-installed');
    expect(presenceStateOf({ state: 'installed', version: 'v0.40.0', lock: SHA })).toBe(
      'installed',
    );
  });
});
