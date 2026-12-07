import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { useDraftStore } from '../../features/compose/index.ts';
import { withAreaMode } from '../../testing/fake-models.ts';
import { fakeParamsStudio, holdFrames } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import { A, B, C, cleanUp, mountReady, pressGenerate } from './test-harness.ts';

import type { MaskRef } from '../../entities/frame/index.ts';
import type { VueWrapper } from '@vue/test-utils';

afterEach(cleanUp);

/** Detail areas alone on frame A, the strength not set: «Авто». */
const AUTO_MASK: MaskRef = {
  id: 'ast_0000000001',
  width: 1024,
  height: 1536,
  editless: true,
  detail: { areas: 2 },
};

/** The panel with the detail mask in the draft and a studio whose first model has a mode that repaints an area. */
async function stage() {
  const studio = holdFrames(fakeParamsStudio(), [A, B, C]);
  const [first] = studio.models;
  if (first !== undefined) {
    studio.models[0] = withAreaMode(first);
  }
  const staged = await mountReady(studio);
  staged.store.emit({ kind: 'masked', id: A, mask: AUTO_MASK });
  await until(() => {
    expect(useDraftStore().mask).toEqual(AUTO_MASK);
  });
  await flushPromises();
  return staged;
}

const press = (wrapper: VueWrapper, init: KeyboardEventInit) =>
  wrapper.get('[data-testid="detail-strength"]').trigger('keydown', init);

describe('the detail strength in the panel', () => {
  it('sends no strength while it reads «Авто»', async () => {
    const { studio } = await stage();
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]?.detail).not.toHaveProperty('strength');
  });

  it('sends the value he moved it to, and a reset gives «Авто» back', async () => {
    const { wrapper, studio } = await stage();
    await press(wrapper, { key: 'ArrowRight' });
    expect(useDraftStore().mask?.detail).toEqual({ areas: 2, strength: 0.55 });
    await press(wrapper, { key: 'Backspace', code: 'Backspace' });
    expect(useDraftStore().mask?.detail).toEqual({ areas: 2 });
    await press(wrapper, { key: 'ArrowLeft' });
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]).toMatchObject({ detail: { strength: 0.45 } });
  });
});
