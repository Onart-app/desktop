import { firstRefSize } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { useDraftStore } from '../../features/compose/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { fakeParamsStudio } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import { cleanUp, mountReady, sliderOf } from './test-harness.ts';

afterEach(() => {
  cleanUp();
  vi.unstubAllGlobals();
});

/** A picture that loads at once with this natural size, as the browser's `Image` does for a local file. */
function stubImage(width: number, height: number): void {
  class FakeImage {
    naturalWidth = width;
    naturalHeight = height;
    onload: (() => void) | null = null;
    set src(_: string) {
      queueMicrotask(() => this.onload?.());
    }
  }
  vi.stubGlobal('Image', FakeImage);
}

beforeEach(() => {
  stubImage(1600, 900);
});

describe('an imported file as the base in a view with no project', () => {
  it('shows the size its own shape makes, read from the file, as a frame’s size is shown', async () => {
    const { wrapper } = await mountReady(fakeParamsStudio(), { projectId: null });
    const draft = useDraftStore();
    draft.addRefs(
      [{ kind: 'asset', id: 'ast_000000000c', name: 'wide.png', thumb: 'blob:wide' }],
      true,
    );
    await nextTick();

    const expected = firstRefSize({ width: 1600, height: 900 }, 1024);
    await until(() => {
      expect(
        sliderOf(wrapper, w().web.widgets.cParamsPanel.width).attributes('aria-valuenow'),
      ).toBe(String(expected.width));
    });
    expect(sliderOf(wrapper, w().web.widgets.cParamsPanel.height).attributes('aria-valuenow')).toBe(
      String(expected.height),
    );
  });
});
