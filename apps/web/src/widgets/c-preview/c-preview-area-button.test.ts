import { describe, expect, it } from 'vitest';

import { B, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { stubView } from '../../testing/stub-view.ts';
import { areaDone, areaLayer, openArea } from './area-dom.ts';
import { setupZoom } from './zoom-dom.ts';

setupZoom(stubView);

/** The viewer on frame B over a studio whose model has the area mode. */
const open = () =>
  openArea({ studio: fakePreviewStudio({ maskMode: true }), frameId: B, order: PREVIEW_IDS }, true);

describe('the area button over the picture', () => {
  it('is pressed while the mode is on, and a second press leaves it and keeps the layer', async () => {
    const opened = await open();
    const edit = () => opened.wrapper.find('[data-testid="preview-edit-area"]');
    expect(edit().attributes('aria-pressed')).not.toBe('true');
    await edit().trigger('click');
    expect(areaDone(opened).exists()).toBe(true);
    expect(edit().attributes('aria-pressed')).toBe('true');
    await edit().trigger('click');
    expect(areaDone(opened).exists()).toBe(false);
    expect(areaLayer(opened).exists()).toBe(true);
    expect(opened.wrapper.emitted('close')).toBeUndefined();
  });
});
