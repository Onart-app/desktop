import { frameFixture } from './fixtures.ts';
import { fakeParamsStudio } from './params-studio.ts';

import type { ParamsStudio } from './params-studio.ts';
import type { FrameId } from '@onart/contracts';

/** The two generated frames of {@link studioWithFrames} (the ids ending in «a» and «b»). */
const FRAMES = ['frm_000000000a', 'frm_000000000b'] as [FrameId, FrameId];

/** A studio whose frames A and B came from a `stub` request (seed 99, the detail profile, a 4:3 ratio). */
export function studioWithFrames(): ParamsStudio {
  const studio = fakeParamsStudio();
  for (const [id, prompt] of [
    [FRAMES[0], 'a fox'],
    [FRAMES[1], 'a cat'],
  ] as const) {
    studio.frames.set(
      id,
      frameFixture(id, {
        model: 'stub',
        mode: 'pattern',
        profile: 'detail',
        prompt,
        seed: 99,
        steps: 10,
        cfg: 3,
        negative: '',
      }),
    );
  }
  studio.turns.push({
    kind: 'generate',
    id: 'trn_0000000001',
    projectId: 'prj_0000000001',
    threadId: 'thr_0000000001',
    author: 'user',
    createdAt: '2026-10-17T11:20:00.000Z',
    jobIds: [],
    request: {
      projectId: 'prj_0000000001',
      threadId: 'thr_0000000001',
      model: 'stub',
      mode: 'pattern',
      prompt: 'a fox',
      profile: 'detail',
      aspect: '4:3',
    },
  });
  return studio;
}
