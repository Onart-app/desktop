import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import CHubStrip from './index.vue';

import type { VueWrapper } from '@vue/test-utils';

const images = Array.from({ length: 8 }, (_, index) => ({
  preview: `/hub/images/${String(index)}?w=256`,
  srcset: `/hub/images/${String(index)}?w=256 256w, /hub/images/${String(index)}?w=768 768w`,
  prompt: index === 0 ? 'a pencil fox' : undefined,
}));

/** The strip's 600 px viewport over 8 tiles of 160 px with 8 px gaps and 16 px gutters (1 328 px of content). */
const VIEWPORT = 600;
const CONTENT = 1328;

let mounted: VueWrapper | undefined;

function mountStrip(count = 8): VueWrapper {
  mounted = mount(CHubStrip, {
    props: { images: images.slice(0, count) },
    attachTo: document.body,
  });
  return mounted;
}
const list = (wrapper: VueWrapper): HTMLElement =>
  wrapper.get<HTMLElement>('[data-testid="hub-strip-list"]').element;
const shown = (wrapper: VueWrapper, id: string): boolean =>
  (wrapper.get(`[data-testid="${id}"]`).element as HTMLElement).style.display !== 'none';

/** Scrolls the list to `left` and lets the strip see it. */
async function scrollTo(wrapper: VueWrapper, left: number): Promise<void> {
  list(wrapper).scrollLeft = left;
  await wrapper.get('[data-testid="hub-strip-list"]').trigger('scroll');
  await nextTick();
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(VIEWPORT);
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(CONTENT);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(160);
});
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('c-hub-strip', () => {
  it('re-evaluates when the strip is resized', async () => {
    let notify: () => void = () => undefined;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          notify = callback;
        }
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    const wrapper = mountStrip();
    await nextTick();
    expect(shown(wrapper, 'hub-strip-next')).toBe(true);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(CONTENT);
    notify();
    await nextTick();
    expect(shown(wrapper, 'hub-strip-next')).toBe(false);
  });

  it('pages by the whole tiles that fit between the gutters, smoothly', async () => {
    const wrapper = mountStrip();
    await nextTick();
    const row = list(wrapper);
    row.style.columnGap = '8px';
    row.style.paddingLeft = '16px';
    const scrollBy = vi.fn();
    row.scrollBy = scrollBy;
    await wrapper.get('[data-testid="hub-strip-next"]').trigger('click');
    // (600 − 2 × 16 + 8) / (160 + 8) = 3 whole tiles of 168
    expect(scrollBy).toHaveBeenLastCalledWith({ left: 3 * 168, behavior: 'smooth' });
    await scrollTo(wrapper, 504);
    await wrapper.get('[data-testid="hub-strip-previous"]').trigger('click');
    expect(scrollBy).toHaveBeenLastCalledWith({ left: -3 * 168, behavior: 'smooth' });
  });

  it('opens a picture with its index and the URL the browser loaded for the tile', async () => {
    const wrapper = mountStrip();
    const tile = wrapper.findAll('[data-testid="hub-strip-tile"]')[2];
    const image = tile?.get('img').element;
    Object.defineProperty(image, 'currentSrc', {
      value: 'http://localhost/hub/images/2?w=768',
      configurable: true,
    });
    await tile?.trigger('click');
    expect(wrapper.emitted('open')).toEqual([[2, 'http://localhost/hub/images/2?w=768']]);
    // a picture the page has not chosen a candidate for still reports the preview it shows
    await wrapper.findAll('[data-testid="hub-strip-tile"]')[3]?.trigger('click');
    expect(wrapper.emitted('open')?.[1]).toEqual([
      3,
      expect.stringContaining('/hub/images/3?w=256') as unknown as string,
    ]);
  });

  it('hands the focus to the tile at the end when the button that had it goes away', async () => {
    const wrapper = mountStrip();
    await nextTick();
    await scrollTo(wrapper, 300);
    const next = wrapper.get('[data-testid="hub-strip-next"]').element as HTMLElement;
    next.focus();
    expect(document.activeElement).toBe(next);
    await scrollTo(wrapper, CONTENT - VIEWPORT);
    const tiles = wrapper.findAll('[data-testid="hub-strip-tile"]');
    expect(document.activeElement).toBe(tiles.at(-1)?.element);
  });
});
