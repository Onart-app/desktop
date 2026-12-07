import { flushPromises } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { stubView } from '../../../testing/stub-view.ts';
import { w } from '../../i18n/index.ts';
import {
  broken,
  count,
  find,
  know,
  loaded,
  open,
  press,
  setupViewer,
  style,
  wheel,
} from './viewer-dom.ts';

setupViewer();

const previousLabel = (): string => w().web.shared.ui.imageViewer.previous;
const nextLabel = (): string => w().web.shared.ui.imageViewer.next;

/** A viewer over a 1000 × 600 stage with 40 / 24 px of room. */
const openPc = (options: Parameters<typeof open>[0] = {}) => {
  stubView();
  return open(options);
};

describe('c-image-viewer on the PC', () => {
  it('places the stand-in at once at its provisional size, with the zoom held, then the original', async () => {
    const { wrapper } = await openPc();
    expect(find(wrapper, 'viewer-picture').exists()).toBe(false);
    loaded('/hub/images/0?w=256', 256, 171);
    await flushPromises();
    expect(find(wrapper, 'viewer-stand-in').attributes('src')).toBe('/hub/images/0?w=256');
    expect(style(wrapper, '--picture-w')).toBe(256);
    const fit = style(wrapper, '--zoom-s');
    expect(find(wrapper, 'viewer-zoom-in').attributes('disabled')).toBeDefined();
    expect(wrapper.find('.c-segmented button:last-child').attributes('aria-disabled')).toBe('true');
    expect(find(wrapper, 'viewer-level').exists()).toBe(false);
    press('Equal');
    await nextTick();
    expect(style(wrapper, '--zoom-s')).toBe(fit);

    loaded('/hub/images/0', 2400, 1600);
    await flushPromises();
    expect(style(wrapper, '--picture-w')).toBe(2400);
    // the same box on screen: 1000 − 2 · 40 px wide for a 3 : 2 picture, 600 − 2 · 24 px high
    expect(style(wrapper, '--zoom-s') * 2400).toBeCloseTo(552 * 1.5);
    expect(find(wrapper, 'viewer-zoom-in').attributes('disabled')).toBeUndefined();
    expect(find(wrapper, 'viewer-note').exists()).toBe(false);
  });

  it('steps with the chevrons and the arrows, and stops at the ends', async () => {
    const { wrapper } = await openPc({ index: 0 });
    expect(wrapper.find(`button[aria-label="${previousLabel()}"]`).exists()).toBe(false);
    await wrapper.find(`button[aria-label="${nextLabel()}"]`).trigger('click');
    expect(count(wrapper)).toBe('2 / 4');
    press('ArrowRight');
    await nextTick();
    press('ArrowRight');
    await nextTick();
    expect(count(wrapper)).toBe('4 / 4');
    expect(wrapper.find(`button[aria-label="${nextLabel()}"]`).exists()).toBe(false);
    press('ArrowRight');
    await nextTick();
    expect(count(wrapper)).toBe('4 / 4');
    press('ArrowLeft');
    await nextTick();
    expect(count(wrapper)).toBe('3 / 4');
    expect(wrapper.emitted('update:index')).toEqual([[1], [2], [3], [2]]);
  });

  it('keeps the keys after a click on a picture or a chevron (the focus lands on the viewer)', async () => {
    const { wrapper } = await openPc({ index: 1 });
    const root = find(wrapper, 'image-viewer').element as HTMLElement;
    // a press on the picture: the browser focuses the nearest focusable ancestor, the viewer
    await know(1);
    await find(wrapper, 'viewer-image').trigger('mousedown');
    root.focus();
    press('ArrowRight');
    await nextTick();
    expect(count(wrapper)).toBe('3 / 4');
    // a press on a chevron: the viewer takes the focus, the chevron does not, and the next key still steps
    const next = wrapper.find(`button[aria-label="${nextLabel()}"]`);
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    next.element.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    await next.trigger('click');
    expect(count(wrapper)).toBe('4 / 4');
    expect(document.activeElement).toBe(root);
    press('ArrowLeft');
    await nextTick();
    expect(count(wrapper)).toBe('3 / 4');
  });

  it('keeps the focus in the viewer when a chevron pressed by key goes away at the end of the row', async () => {
    const { wrapper } = await openPc({ index: 2 });
    const root = find(wrapper, 'image-viewer').element as HTMLElement;
    const next = wrapper.find(`button[aria-label="${nextLabel()}"]`).element as HTMLElement;
    next.focus();
    next.click();
    await nextTick();
    await nextTick();
    expect(count(wrapper)).toBe('4 / 4');
    expect(wrapper.find(`button[aria-label="${nextLabel()}"]`).exists()).toBe(false);
    expect(document.activeElement).toBe(root);
    // so Esc still closes only the viewer
    expect(press('Escape').defaultPrevented).toBe(true);
    expect(wrapper.emitted('close')).toHaveLength(1);
  });

  it('closes on Esc and a Space tap, and the key goes no further', async () => {
    const { wrapper } = await openPc();
    const behind = vi.fn();
    document.body.addEventListener('keydown', behind);
    const esc = press('Escape');
    expect(esc.defaultPrevented).toBe(true);
    expect(wrapper.emitted('close')).toHaveLength(1);
    expect(behind).not.toHaveBeenCalled();
    (find(wrapper, 'image-viewer').element as HTMLElement).focus();
    press('Space');
    expect(wrapper.emitted('close')).toHaveLength(2);
    document.body.removeEventListener('keydown', behind);
  });

  it('closes with «Назад»', async () => {
    const { wrapper } = await openPc();
    await find(wrapper, 'viewer-back').trigger('click');
    expect(wrapper.emitted('close')).toHaveLength(1);
  });

  it('says how it closed: a press then «Назад» is a pointer, Esc and a keyboard «Назад» are keys', async () => {
    const { wrapper } = await openPc();
    const root = find(wrapper, 'image-viewer');
    await root.trigger('mousedown');
    await find(wrapper, 'viewer-back').trigger('click');
    expect(wrapper.emitted('close')?.[0]).toEqual(['pointer']);
    await root.trigger('mousedown');
    press('Escape');
    expect(wrapper.emitted('close')?.[1]).toEqual(['key']);
    await root.trigger('mousedown');
    await find(wrapper, 'viewer-back').trigger('keydown', { key: 'Enter', code: 'Enter' });
    await find(wrapper, 'viewer-back').trigger('click');
    expect(wrapper.emitted('close')?.[2]).toEqual(['key']);
  });

  it('zooms with the keys, fits with Shift+1 and shows 100 % of device pixels', async () => {
    const { wrapper } = await openPc();
    await know(0);
    const fit = style(wrapper, '--zoom-s');
    press('Equal');
    await nextTick();
    expect(style(wrapper, '--zoom-s')).toBeGreaterThan(fit);
    press('Digit1', { shiftKey: true });
    await nextTick();
    expect(style(wrapper, '--zoom-s')).toBeCloseTo(fit);
    press('Digit0', { shiftKey: true });
    await nextTick();
    expect(style(wrapper, '--zoom-s')).toBe(1);
    expect(find(wrapper, 'viewer-level').exists()).toBe(false);
    press('Minus');
    await nextTick();
    expect(style(wrapper, '--zoom-s')).toBeCloseTo(1 / Math.SQRT2);
    expect(find(wrapper, 'viewer-level').text().replace(/\s/g, ' ')).toBe('71%');
  });

  it('takes the wheel: Ctrl zooms and the page never zooms, a plain wheel pans', async () => {
    const { wrapper } = await openPc();
    await know(0);
    const fit = style(wrapper, '--zoom-s');
    const ctrl = wheel(find(wrapper, 'viewer-view').element, -100, true);
    expect(ctrl.defaultPrevented).toBe(true);
    await nextTick();
    expect(style(wrapper, '--zoom-s')).toBeGreaterThan(fit);
    expect(wheel(find(wrapper, 'viewer-view').element, 100).defaultPrevented).toBe(true);
  });

  it('leaves Tab to the box around it', async () => {
    const { wrapper } = await openPc();
    expect(press('Tab').defaultPrevented).toBe(false);
    expect(wrapper.emitted('close')).toBeUndefined();
  });

  it('leaves Space to a focused button', async () => {
    const { wrapper } = await openPc();
    (find(wrapper, 'viewer-back').element as HTMLElement).focus();
    expect(press('Space').defaultPrevented).toBe(false);
  });

  it('keeps the stand-in and says «Оригінал недоступний» when the original fails', async () => {
    const { wrapper } = await openPc();
    loaded('/hub/images/0?w=256', 256, 171);
    broken('/hub/images/0');
    await flushPromises();
    expect(find(wrapper, 'viewer-stand-in').exists()).toBe(true);
    expect(find(wrapper, 'viewer-note').text()).toBe(
      w().web.shared.ui.imageViewer.originalUnavailable,
    );
    expect(find(wrapper, 'viewer-empty').exists()).toBe(false);
    // the zoom stays held
    expect(find(wrapper, 'viewer-zoom-in').attributes('disabled')).toBeDefined();
  });

  it('draws a picture without a stand-in once the original is known', async () => {
    const { wrapper } = await openPc({ images: [{ src: '/hub/images/9' }] });
    expect(find(wrapper, 'viewer-picture').exists()).toBe(false);
    loaded('/hub/images/9', 800, 800);
    await flushPromises();
    expect(find(wrapper, 'viewer-stand-in').exists()).toBe(false);
    expect(style(wrapper, '--picture-w')).toBe(800);
    expect(find(wrapper, 'viewer-zoom-in').attributes('disabled')).toBeUndefined();
  });

  it('forgets the old picture when it steps: the next one starts from its stand-in', async () => {
    const { wrapper } = await openPc();
    await know(0);
    press('ArrowRight');
    await nextTick();
    expect(find(wrapper, 'viewer-picture').exists()).toBe(false);
    loaded('/hub/images/1?w=256', 256, 256);
    await flushPromises();
    expect(style(wrapper, '--picture-w')).toBe(256);
    expect(find(wrapper, 'viewer-image').attributes('src')).toBe('/hub/images/1');
    expect(find(wrapper, 'viewer-image').attributes('alt')).toBe(`${w().web.shared.ui.frame} 2`);
  });
});
