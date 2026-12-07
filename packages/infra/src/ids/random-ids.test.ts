import {
  AssetIdSchema,
  FrameIdSchema,
  JobIdSchema,
  ProjectIdSchema,
  ThreadIdSchema,
  TurnIdSchema,
} from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { randomIds } from './random-ids.ts';

describe('randomIds', () => {
  it('draws ids every contracts schema accepts, for each kind', () => {
    expect(ProjectIdSchema.parse(randomIds.next('project'))).toMatch(/^prj_/);
    expect(ThreadIdSchema.parse(randomIds.next('thread'))).toMatch(/^thr_/);
    expect(TurnIdSchema.parse(randomIds.next('turn'))).toMatch(/^trn_/);
    expect(JobIdSchema.parse(randomIds.next('job'))).toMatch(/^job_/);
    expect(FrameIdSchema.parse(randomIds.next('frame'))).toMatch(/^frm_/);
    expect(AssetIdSchema.parse(randomIds.next('asset'))).toMatch(/^ast_/);
  });

  it('does not repeat itself and uses the whole alphabet', () => {
    const ids = Array.from({ length: 2000 }, () => randomIds.next('job'));
    expect(new Set(ids).size).toBe(ids.length);
    const chars = new Set<string>();
    for (const id of ids) {
      for (const char of id.slice(4)) {
        chars.add(char);
      }
    }
    expect(chars.size).toBe(32);
  });
});
