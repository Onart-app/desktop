import { afterEach, describe, expect, it } from 'vitest';

import { frameFixture } from '../../testing/fixtures.ts';
import { A, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { until } from '../../testing/until.ts';
import { mounted } from './test-dom.ts';
import { mountPreview } from './test-harness.ts';

import type { StudioClient } from '../../shared/api/index.ts';
import type { FrameId } from '@onart/contracts';

/** A frame of another workspace, and the pictures of the request that followed into the open frame's project as assets. */
const ELSEWHERE = 'frm_00000000ff' as FrameId;
const ASSET_REF = 'ast_000000000d';
const ASSET_BASE = 'ast_000000000e';

/** The viewer on frame A, whose stored request names a base and two references that came from another project. */
function openOver(status: 'active' | 'trashed') {
  const studio = fakePreviewStudio({
    over: { refs: ['c'.repeat(64), 'd'.repeat(64)], init: 'e'.repeat(64) },
  });
  studio.frames.set(ELSEWHERE, frameFixture(ELSEWHERE, { projectId: 'prj_00000000ff', status }));
  const client = {
    ...studio.client,
    threads: {
      ...studio.client.threads,
      get: () =>
        Promise.resolve({
          thread: { id: 'thr_0000000001' },
          turns: [
            {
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
                model: 'qwen-image-2.1',
                mode: 'edit',
                prompt: 'a fox',
                profile: 'standard',
                aspect: '4:3',
                init: ASSET_BASE,
                refs: [ELSEWHERE, ASSET_REF],
              },
            },
          ],
        }),
    },
  } as unknown as StudioClient;
  const view = mountPreview(client, A, PREVIEW_IDS);
  mounted.push(view.wrapper);
  return view.wrapper;
}

const pictures = (wrapper: ReturnType<typeof openOver>): string[] =>
  wrapper.findAll('[data-testid="preview-refs"] img').map((image) => image.attributes('src') ?? '');

afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
});

describe('the viewer’s references row for pictures of another project or workspace', () => {
  it('draws the live frame of another workspace, the asset it followed in as, and a base that is such an asset', async () => {
    const wrapper = openOver('active');
    await until(() => {
      expect(pictures(wrapper)).toEqual([
        `/assets/${ASSET_BASE}`,
        `/files/${ELSEWHERE}?w=256`,
        `/assets/${ASSET_REF}`,
      ]);
    });
  });

  it('draws a frame of another workspace that is in the trash as gone: no picture', async () => {
    const wrapper = openOver('trashed');
    await until(() => {
      expect(pictures(wrapper)).toEqual([`/assets/${ASSET_BASE}`, `/assets/${ASSET_REF}`]);
    });
    expect(wrapper.findAll('[data-testid="preview-refs"] [data-testid="ref-circle"]')).toHaveLength(
      3,
    );
  });
});
