import { afterEach, describe, expect, it } from 'vitest';

import { fakeStudio, gen, inputsOf, stopFakeStudio, studioRoutes } from './testing/fake-studio.ts';
import { FRAME, PROJECT, SUBMITTED, THREAD } from './testing/fixtures.ts';

afterEach(stopFakeStudio);

/** A studio whose frame was made by a stored request with these detail areas' options. */
function studioWithDetail(detail: object): Promise<string> {
  return fakeStudio(
    studioRoutes({
      '/rpc/projects/list': () => [PROJECT],
      '/rpc/threads/ensure': () => THREAD,
      '/rpc/generate/submit': () => SUBMITTED,
      '/rpc/frames/get': () => FRAME,
      '/rpc/threads/get': () => ({
        thread: THREAD,
        turns: [
          {
            kind: 'generate',
            id: FRAME.turnId,
            projectId: PROJECT.id,
            threadId: THREAD.id,
            author: 'agent:cli',
            createdAt: '2026-10-16T10:00:00.000Z',
            jobIds: [],
            request: {
              projectId: PROJECT.id,
              threadId: THREAD.id,
              model: 'qwen-image-2.1',
              mode: 'img2img',
              prompt: 'a street',
              init: FRAME.id,
              mask: 'ast_0000000002',
              detail,
            },
          },
        ],
      }),
    }),
  );
}

describe('onart run --from a frame with detail areas', () => {
  it('keeps the areas’ own prompts of the stored request, and --detail-prompt replaces them', async () => {
    const areas = [{ bounds: { x: 10, y: 20, width: 200, height: 300 }, prompt: 'a red car' }];
    const url = await studioWithDetail({ strength: 0.5, prompt: 'a street', areas });

    await gen(['run', '--from', FRAME.id], { ONART_URL: url });
    await gen(['run', '--from', FRAME.id, '--detail-prompt', 'a blue van'], { ONART_URL: url });

    expect(inputsOf('/rpc/generate/submit')).toEqual([
      expect.objectContaining({ detail: { strength: 0.5, prompt: 'a street', areas } }),
      expect.objectContaining({ detail: { strength: 0.5, prompt: 'a blue van' } }),
    ]);
  });

  it('keeps a stored request’s absent strength absent', async () => {
    const url = await studioWithDetail({ prompt: 'a street' });

    await gen(['run', '--from', FRAME.id], { ONART_URL: url });

    const [sent] = inputsOf('/rpc/generate/submit');
    expect(sent).toMatchObject({ detail: { prompt: 'a street' } });
    expect((sent as { detail: object }).detail).not.toHaveProperty('strength');
  });
});
