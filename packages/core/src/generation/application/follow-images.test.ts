import { describe, expect, it } from 'vitest';

import { makeFollowRefs } from '../../frames/index.ts';
import { fakeImageBytes } from '../../testing/index.ts';
import { A, B } from '../../testing/move-world.ts';
import { setupSession } from '../../testing/session-world.ts';
import { followImages } from './follow-images.ts';

import type { GenerationRequest } from '@onart/contracts';

describe('followImages', () => {
  it('brings a picture of another project into this one in every field, a named input too', async () => {
    const w = setupSession();
    w.projects.insert(B);
    const follow = makeFollowRefs({
      frames: w.frames,
      assets: w.assets,
      projects: w.projects,
      session: w.pictures,
      frameBytes: w.frameBytes,
      uploadAsset: w.uploadAsset,
    });
    const control = await w.uploadAsset({
      projectId: A.id,
      name: 'pose.png',
      bytes: fakeImageBytes(),
    });
    const request: GenerationRequest = {
      projectId: B.id,
      threadId: 'thr_abcdefghjk',
      model: 'fake-model',
      mode: 'guided',
      prompt: 'a coin',
      images: { control: [control.id] },
    };

    const followed = await followImages(follow, request);

    expect(followed.images?.control?.[0]).toMatch(/^ast_/);
    expect(followed.images?.control?.[0]).not.toBe(control.id);
    expect(w.assets.listByProject(B.id)).toHaveLength(1);
    expect(followed.refs).toBeUndefined();
    expect(await followImages(undefined, request)).toBe(request);
  });
});
