import { afterEach, describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { clearToasts } from '../../shared/ui/index.ts';
import { A, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { until } from '../../testing/until.ts';
import { button, mounted, press, toastTexts } from './test-dom.ts';
import { mountPreview } from './test-harness.ts';

afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
  clearToasts();
});

describe('[2] in the viewer of a frame that is already 2048', () => {
  it('sends nothing: the row is disabled with its reason, and the key checks the same thing', async () => {
    const studio = fakePreviewStudio({ over: { width: 2048, height: 1152 } });
    const view = mountPreview(studio.client, A, PREVIEW_IDS);
    mounted.push(view.wrapper);
    await until(() => {
      expect(view.wrapper.find('[data-testid="preview-prompt"]').exists()).toBe(true);
    });
    expect(
      button(view.wrapper, w().web.features.frameActions.rows.upscale).attributes('aria-disabled'),
    ).toBe('true');

    press('Digit2');
    // the next key's call is the signal that the first one had its turn
    press('KeyB');
    await until(() => {
      expect(studio.calls.run).toHaveBeenCalledWith({ frameId: A, kind: 'cutout' });
    });
    expect(studio.calls.run).toHaveBeenCalledTimes(1);
    expect(toastTexts()).toEqual([]);
  });
});
