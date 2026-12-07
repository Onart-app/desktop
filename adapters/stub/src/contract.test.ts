import { checkAdapter } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import manifestJson from '../manifest.json' with { type: 'json' };

import { stubAdapter } from './adapter.ts';

import type { StubPayload } from './payload.ts';
import type { EngineJob } from '@onart/contracts';

/** The stub payload says its size directly, so the check compares sizes exactly. */
const outputSize = (job: EngineJob) => {
  const { width, height } = job.payload as StubPayload;
  return { width, height };
};

describe('the adapter contract', () => {
  it('holds for every mode × profile, sizes compared exactly', () => {
    expect(checkAdapter(stubAdapter, manifestJson, { outputSize })).toEqual([]);
  });
});
