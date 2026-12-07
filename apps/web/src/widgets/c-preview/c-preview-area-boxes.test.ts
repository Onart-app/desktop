import { describe, expect, it } from 'vitest';
import { nextTick } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { fakePreviewStudio, B, PREVIEW_IDS } from '../../testing/preview-studio.ts';
import { qwenInfo, withBoxesMode } from '../../testing/fake-models.ts';
import { stubView } from '../../testing/stub-view.ts';
import { until } from '../../testing/until.ts';
import { areaDone as done, openArea } from './area-dom.ts';
import { button } from './test-dom.ts';
import { firePointer, setupZoom, viewOf } from './zoom-dom.ts';

import type { ZoomOpened } from './zoom-dom.ts';

setupZoom(stubView);

/** The viewer on frame B over a studio whose model takes layout boxes (and has no mask mode), or takes none. */
async function openBoxed(boxes: boolean) {
  const info = boxes ? withBoxesMode(qwenInfo()) : qwenInfo();
  const studio = fakePreviewStudio({ models: [info] });
  const opened = await openArea({ studio, frameId: B, order: PREVIEW_IDS }, boxes);
  return opened;
}

const card = (opened: Pick<ZoomOpened, 'wrapper'>) =>
  opened.wrapper.find('[data-testid="box-card"]');

/** A drag on the picture from one point to another, as the boxes tool takes it. */
async function drag(opened: ZoomOpened, from: [number, number], to: [number, number]) {
  const view = viewOf(opened).element;
  firePointer(view, 'pointerdown', { x: from[0], y: from[1] });
  await nextTick();
  firePointer(view, 'pointermove', { x: to[0], y: to[1] });
  firePointer(view, 'pointerup', { x: to[0], y: to[1] });
  await nextTick();
}

/** Types `words` into the open card's field. */
async function write(opened: ZoomOpened, words: string) {
  await card(opened).find('textarea').setValue(words);
}

describe('the boxes tool of the area editor', () => {
  it('draws a box, opens its card by it, closes the card on Enter and hands the box to the panel on «Готово»', async () => {
    const opened = await openBoxed(true);
    await button(opened.wrapper, 'Правити ділянку').trigger('click');
    await drag(opened, [420, 200], [540, 340]);
    await until(() => {
      expect(card(opened).exists()).toBe(true);
    });
    await write(opened, ' ORBIT RADIO ');
    await card(opened).find('textarea').trigger('keydown', { key: 'Enter', code: 'Enter' });
    expect(card(opened).exists()).toBe(false);
    expect(opened.wrapper.find('[data-testid="box-1"]').exists()).toBe(true);
    await done(opened).trigger('click');
    await until(() => {
      expect(opened.intents.at(-1)).toMatchObject({
        kind: 'masked',
        id: B,
        mask: null,
        boxes: [{ kind: 'text', words: 'ORBIT RADIO' }],
      });
    });
    expect(opened.studio.calls.upload).not.toHaveBeenCalled();
  });

  it('puts a box away that was left with no words when its card closes, and «Готово» waits for a box with words', async () => {
    const opened = await openBoxed(true);
    await button(opened.wrapper, 'Правити ділянку').trigger('click');
    await drag(opened, [420, 200], [540, 340]);
    await until(() => {
      expect(card(opened).exists()).toBe(true);
    });
    await card(opened).find('textarea').trigger('keydown', { key: 'Escape', code: 'Escape' });
    expect(card(opened).exists()).toBe(false);
    expect(opened.wrapper.find('[data-testid="box-1"]').exists()).toBe(false);
    expect(done(opened).attributes('aria-disabled')).toBe('true');
  });

  it('closes the card on Enter from a swatch too, and leaves the viewer open', async () => {
    const opened = await openBoxed(true);
    await button(opened.wrapper, 'Правити ділянку').trigger('click');
    await drag(opened, [420, 200], [540, 340]);
    await until(() => {
      expect(card(opened).exists()).toBe(true);
    });
    await write(opened, 'ORBIT');
    const swatch = card(opened).find('[data-testid="box-colour"]');
    await swatch.trigger('click');
    await swatch.trigger('keydown', { key: 'Enter', code: 'Enter' });
    expect(card(opened).exists()).toBe(false);
    expect(opened.intents).toEqual([]);
    expect(done(opened).exists()).toBe(true);
  });

  it('is not offered on a model whose modes take no boxes', async () => {
    const opened = await openBoxed(false);
    // that model has no mask mode either: the editor refuses, and no «Рамки» stands anywhere
    expect(opened.wrapper.find('[data-testid="area-tools-well"]').exists()).toBe(false);
    const tool = w().web.widgets.cPreview.area.boxes;
    expect(opened.wrapper.find(`button[aria-label="${tool}"]`).exists()).toBe(false);
  });
});
