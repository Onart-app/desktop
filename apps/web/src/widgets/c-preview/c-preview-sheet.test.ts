import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { stubView } from '../../testing/stub-view.ts';
import { A, fakePreviewStudio, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { openPhone, pointer, prop, rootOf, setupPhone, START, writeText } from './phone-dom.ts';
import { toastTexts } from './test-dom.ts';

import type { FrameId } from '@onart/contracts';
import { until } from '../../testing/until.ts';

setupPhone(stubView);

/** Mounts the preview on `frameId` over a fake studio at phone width. */
const open = (frameId: FrameId, options?: Parameters<typeof fakePreviewStudio>[0]) =>
  openPhone(fakePreviewStudio(options), frameId, PREVIEW_IDS);

describe('the info sheet', () => {
  it('copies all the parameters from the button under them', async () => {
    const view = await open(A);
    await view.wrapper.setProps({ info: true });
    await view.wrapper.find('[data-testid="preview-copy-params"]').trigger('click');
    await until(() => {
      expect(writeText).toHaveBeenCalled();
    });
    expect(toastTexts()).toContain(
      w().web.widgets.cPreview.copy.done(w().web.widgets.cPreview.block.paramsCopy),
    );
  });

  it('closes on Esc before the preview does', async () => {
    const view = await open(A);
    await view.wrapper.setProps({ info: true });
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(view.wrapper.emitted('info')).toEqual([[false]]);
    expect(view.wrapper.emitted('close')).toBeUndefined();
    await view.wrapper.setProps({ info: false });
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Escape', bubbles: true, cancelable: true }),
    );
    expect(view.wrapper.emitted('close')).toHaveLength(1);
  });

  it('closes on a drag down of its head, and a body scrolled to the top, by a quarter of its height', async () => {
    const view = await open(A);
    await view.wrapper.setProps({ info: true });
    const head = view.wrapper.find('[data-testid="preview-sheet-head"]').element;
    pointer(head, 'pointerdown', START, { t: 0 });
    pointer(head, 'pointermove', { x: START.x, y: START.y + 60 }, { t: 100 });
    await view.wrapper.vm.$nextTick();
    expect(prop(rootOf(view).element, '--sheet-shift')).toBe('60px');
    pointer(head, 'pointerup', { x: START.x, y: START.y + 60 }, { t: 2000 });
    expect(view.wrapper.emitted('info')).toBeUndefined();

    pointer(head, 'pointerdown', START, { t: 3000 });
    pointer(head, 'pointermove', { x: START.x, y: START.y + 120 }, { t: 3400 });
    pointer(head, 'pointerup', { x: START.x, y: START.y + 120 }, { t: 4000 });
    expect(view.wrapper.emitted('info')).toEqual([[false]]);

    const body = view.wrapper.find('[data-testid="preview-sheet-body"]').element;
    pointer(body, 'pointerdown', START, { t: 5000 });
    pointer(body, 'pointermove', { x: START.x, y: START.y + 150 }, { t: 5400 });
    pointer(body, 'pointerup', { x: START.x, y: START.y + 150 }, { t: 6000 });
    expect(view.wrapper.emitted('info')).toEqual([[false], [false]]);
  });

  it('leaves a scrolled body to scroll, and a drag up to the body', async () => {
    const view = await open(A);
    await view.wrapper.setProps({ info: true });
    const body = view.wrapper.find('[data-testid="preview-sheet-body"]');
    (body.element as HTMLElement).scrollTop = 80;
    await body.trigger('scroll');
    pointer(body.element, 'pointerdown', START, { t: 0 });
    pointer(body.element, 'pointermove', { x: START.x, y: START.y + 200 }, { t: 400 });
    pointer(body.element, 'pointerup', { x: START.x, y: START.y + 200 }, { t: 800 });
    expect(view.wrapper.emitted('info')).toBeUndefined();

    (body.element as HTMLElement).scrollTop = 0;
    await body.trigger('scroll');
    pointer(body.element, 'pointerdown', START, { t: 2000 });
    pointer(body.element, 'pointermove', { x: START.x, y: START.y - 200 }, { t: 2400 });
    pointer(body.element, 'pointerup', { x: START.x, y: START.y - 200 }, { t: 2800 });
    expect(view.wrapper.emitted('info')).toBeUndefined();
  });
});
