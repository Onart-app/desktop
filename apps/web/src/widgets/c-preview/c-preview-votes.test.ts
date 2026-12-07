import { afterEach, describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { A, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { until } from '../../testing/until.ts';
import { button, mounted } from './test-dom.ts';
import { mountPreview } from './test-harness.ts';

afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
});

describe('the votes group of the stage footer and the «Обране» star after the dislike', () => {
  it('stars the frame, shows the star pressed, and takes it off', async () => {
    const studio = fakePreviewStudio();
    const { wrapper } = mountPreview(studio.client, A, PREVIEW_IDS);
    mounted.push(wrapper);
    await until(() => {
      expect(wrapper.find('[data-testid="preview-votes"]').exists()).toBe(true);
    });
    const group = wrapper.find('[data-testid="preview-votes"]');
    expect(group.findAll('button').map((item) => item.attributes('aria-label'))).toEqual([
      w().web.widgets.cPreview.like,
      w().web.widgets.cPreview.dislike,
      w().web.features.frameActions.rows.favoriteOn,
    ]);
    await button(wrapper, w().web.features.frameActions.rows.favoriteOn).trigger('click');
    expect(studio.calls.favorite).toHaveBeenCalledWith({ ids: [A], favorite: true });
    await until(() => {
      expect(
        button(wrapper, w().web.features.frameActions.rows.favoriteOff).attributes('aria-pressed'),
      ).toBe('true');
    });
    await button(wrapper, w().web.features.frameActions.rows.favoriteOff).trigger('click');
    expect(studio.calls.favorite).toHaveBeenLastCalledWith({ ids: [A], favorite: false });
  });
});
