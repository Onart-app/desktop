import { describe, expect, it, vi } from 'vitest';

import { stubView } from '../../testing/stub-view.ts';
import { A, B, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { until } from '../../testing/until.ts';
import { openPhone, setupPhone, writeText } from './phone-dom.ts';
import { PHONE_QUERY, TOUCH_QUERY } from '../../shared/lib/index.ts';

import type { Frame, FrameId } from '@onart/contracts';

setupPhone(stubView);

/** The phone's preview over a card of A (the main) and B (an edit of it); C is a card of its own. */
async function openCard(frameId: FrameId) {
  const studio = fakePreviewStudio();
  const { frames } = studio;
  const need = (id: FrameId): Frame => {
    const found = frames.get(id);
    if (found === undefined) {
      throw new Error(`no frame ${id}`);
    }
    return found;
  };
  frames.set(B, { ...need(B), cardId: A, main: false });
  const client = {
    ...studio.client,
    frames: {
      ...studio.client.frames,
      versions: () =>
        Promise.resolve(structuredClone({ cardId: A, items: [frames.get(A), frames.get(B)] })),
    },
  } as unknown as typeof studio.client;
  return openPhone({ ...studio, client }, frameId, PREVIEW_IDS);
}

describe('a tap on a value in the phone’s sheet', () => {
  it('copies it on a finger, and leaves it to be selected under a mouse', async () => {
    const view = await openCard(A);
    const seed = view.wrapper.find('[data-testid="preview-row-seed"] dd');
    await seed.trigger('click');
    expect(writeText).not.toHaveBeenCalled();
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === PHONE_QUERY || query === TOUCH_QUERY,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    await seed.trigger('click');
    await until(() => {
      expect(writeText).toHaveBeenCalledWith('4242');
    });
    await view.wrapper.find('[data-testid="preview-prompt"] p').trigger('click');
    await until(() => {
      expect(writeText).toHaveBeenLastCalledWith('a fox in snow');
    });
  });
});
