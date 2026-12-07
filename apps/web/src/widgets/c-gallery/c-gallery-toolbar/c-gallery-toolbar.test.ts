import { enableAutoUnmount, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { w } from '../../../shared/i18n/index.ts';
import { CSlider } from '../../../shared/ui/index.ts';
import CGalleryToolbar from './index.vue';

import type { VueWrapper } from '@vue/test-utils';

/** What a test mounted: unmounted after it, so a late resize measure never renders into a detached page. */
const mounted: VueWrapper[] = [];

afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

// a wrapper left mounted would patch the cleared body later (an unhandled «insertBefore of null» under load)
enableAutoUnmount(afterEach);

/** happy-dom has no layout: the toolbar measures `clientWidth`, so say how wide the row is. */
function rowWidth(px: number): void {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(px);
}

/** happy-dom has no layout: say how wide each part of the row is (`data-toolbar-part`), as the browser would measure it. */
function partWidths(widths: Record<string, number>): void {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return widths[this.dataset.toolbarPart ?? ''] ?? 0;
  });
}

const toolbar = (extra: Record<string, unknown> = {}) => {
  const wrapper = mount(CGalleryToolbar, {
    props: {
      title: 'Дуже довга назва проєкту, яка не вміщається',
      count: '14 кадрів',
      projectView: true,
      filter: 'all',
      author: 'all',
      grouped: false,
      rowHeight: 240,
      ...extra,
    },
    attachTo: document.body,
  });
  mounted.push(wrapper);
  return wrapper;
};

describe('the collection chooser (the panel folded)', () => {
  it.each([
    ['the rename field', { rename: () => Promise.resolve(true) }],
    ['a plain title', { projectView: false }],
  ])(
    'says choose with its own button, after %s, and is drawn only on the chooser’s word',
    async (_label, extra) => {
      const wrapper = toolbar({ ...extra, chooser: true, count: '14' });
      const button = wrapper.get('[data-testid="collection-chooser"]');
      await button.trigger('click');
      expect(wrapper.emitted('choose')?.[0]).toEqual([button.element]);

      await wrapper.setProps({ chooser: false });
      expect(wrapper.find('[data-testid="collection-chooser"]').exists()).toBe(false);
    },
  );
});

describe('the anonymous session’s row', () => {
  it('draws no author filter and no vote filter, in the row or in the «⋯» (no agent reaches the session)', async () => {
    rowWidth(1400);
    const wide = toolbar({ anonymous: true });
    await wide.vm.$nextTick();
    expect(wide.find('.c-gallery-toolbar__author').exists()).toBe(false);
    expect(wide.find('[data-toolbar-part="vote"]').exists()).toBe(false);
    expect(wide.find('.c-gallery-toolbar__size').exists()).toBe(true);

    rowWidth(300);
    const narrow = toolbar({ anonymous: true });
    await narrow.vm.$nextTick();
    await narrow.find('[data-testid="toolbar-more"]').trigger('click');
    expect(document.body.querySelector('[data-menu-value^="author:"]')).toBeNull();
  });

  it('keeps the author filter in a normal project', async () => {
    rowWidth(1400);
    const wrapper = toolbar({ anonymous: false });
    await wrapper.vm.$nextTick();
    expect(wrapper.find('.c-gallery-toolbar__author').exists()).toBe(true);
  });
});

describe('the «⋯» of a narrow row', () => {
  it('holds the toolbar’s own compact slider first in the menu, with no word, keycaps or value, and the row height follows it', async () => {
    rowWidth(300);
    const wrapper: VueWrapper = toolbar({
      'onUpdate:rowHeight': (value: number) => wrapper.setProps({ rowHeight: value }),
    });
    await wrapper.vm.$nextTick();
    expect(wrapper.find('.c-gallery-toolbar__size').exists()).toBe(false);
    await wrapper.find('[data-testid="toolbar-more"]').trigger('click');
    const row = document.body.querySelector<HTMLElement>('[data-menu-value="row-height"]');
    expect(row).not.toBeNull();
    expect(row?.querySelector('.c-slider_compact')).not.toBeNull();
    expect(row?.querySelectorAll('.c-slider__icon')).toHaveLength(2);
    expect(row?.querySelectorAll('kbd')).toHaveLength(0);
    expect(row?.textContent.trim()).toBe('');
    expect(row?.previousElementSibling).toBeNull();
    row?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(wrapper.emitted('update:rowHeight')?.at(-1)).toEqual([248]);
  });

  it('splits by the parts’ measured widths, not by a guess: a wider author filter leaves the row sooner, and the vote filter stays', async () => {
    rowWidth(800);
    partWidths({ vote: 140, group: 36, author: 400, rowHeight: 100, more: 36 });
    const wrapper = toolbar();
    await wrapper.vm.$nextTick();
    await wrapper.vm.$nextTick();
    expect(wrapper.find('[data-testid="toolbar-more"]').exists()).toBe(true);
    expect(wrapper.find('.c-gallery-toolbar__author').exists()).toBe(false);
    expect(wrapper.find('.c-gallery-toolbar__size').exists()).toBe(false);
    // the most used filter is the last to leave: it still stands in the row
    expect(wrapper.find('.c-gallery-toolbar__filter').exists()).toBe(true);
  });

  it('gives the focus back to the «⋯» button when Esc closes its menu', async () => {
    rowWidth(300);
    const wrapper = toolbar();
    await wrapper.vm.$nextTick();
    const more = wrapper.find<HTMLElement>('[data-testid="toolbar-more"]');
    await more.trigger('click');
    const menu = document.body.querySelector<HTMLElement>('[role="menu"]');
    expect(menu).not.toBeNull();
    menu?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await wrapper.vm.$nextTick();
    expect(document.activeElement).toBe(more.element);
  });

  it('leaves room for the trash’s «Очистити кошик» as it measures, and the slider goes under the «⋯» when it does not fit beside it', async () => {
    rowWidth(640);
    partWidths({ rowHeight: 240, empty: 300, more: 36 });
    const wrapper = toolbar({ projectView: false, emptiable: true });
    await wrapper.vm.$nextTick();
    await wrapper.vm.$nextTick();
    expect(wrapper.find('.c-gallery-toolbar__size').exists()).toBe(false);
    expect(wrapper.find('[data-testid="empty-trash"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="toolbar-more"]').exists()).toBe(true);
  });

  it('moves the trash’s «Очистити кошик» under the «⋯» when the name would be squeezed, and it still asks the same question', async () => {
    rowWidth(300);
    partWidths({ rowHeight: 240, empty: 139, more: 36 });
    const wrapper = toolbar({ projectView: false, emptiable: true });
    await wrapper.vm.$nextTick();
    await wrapper.vm.$nextTick();
    expect(wrapper.find('[data-testid="empty-trash"]').exists()).toBe(false);
    await wrapper.find('[data-testid="toolbar-more"]').trigger('click');
    const row = [...document.body.querySelectorAll<HTMLElement>('[role="menu"] button')].find(
      (el) => el.textContent.trim() === 'Очистити кошик',
    );
    expect(row).toBeDefined();
    row?.click();
    expect(wrapper.emitted('empty')).toHaveLength(1);
  });

  it('sets a group’s value by a pick, chooses the view, and keeps a chosen choice when it is picked again', async () => {
    rowWidth(300);
    const wrapper: VueWrapper = toolbar({
      'onUpdate:filter': (value: string) => wrapper.setProps({ filter: value }),
      'onUpdate:author': (value: string) => wrapper.setProps({ author: value }),
      'onUpdate:grouped': (value: boolean) => wrapper.setProps({ grouped: value }),
    });
    await wrapper.vm.$nextTick();
    await wrapper.find('[data-testid="toolbar-more"]').trigger('click');
    const row = (label: string): HTMLElement => {
      const found = [
        ...document.body.querySelectorAll<HTMLElement>(
          '[role="menu"] [data-value], [role="menu"] button',
        ),
      ].find((el) => el.textContent.trim() === label);
      if (found === undefined) {
        throw new Error(`no row ${label}`);
      }
      return found;
    };
    // all three are lit: a press puts that one out and no other, a press on an unlit one lights it
    row('Вподобані').click();
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('update:filter')?.at(-1)).toEqual(['not-like']);
    row('Дизлайкнуті').click();
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('update:filter')?.at(-1)).toEqual(['unvoted']);
    row('Вподобані').click();
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('update:filter')?.at(-1)).toEqual(['not-dislike']);
    row('Лише агента').click();
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('update:author')?.at(-1)).toEqual(['agent']);
    row('Рядами').click();
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('update:grouped')?.at(-1)).toEqual([true]);
    row('Плитками').click();
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('update:grouped')?.at(-1)).toEqual([false]);
    // a chosen row is filled and stays chosen when it is picked again; the only lit vote segment stays lit
    expect(row(w().web.widgets.cGallery.view.tiles).getAttribute('aria-checked')).toBe('true');
    row('Вподобані').click();
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('update:filter')?.at(-1)).toEqual(['unvoted']);
    const filterEvents = wrapper.emitted('update:filter')?.length;
    row('Без оцінки').click();
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('update:filter')).toHaveLength(filterEvents ?? 0);
  });
});

describe('the toolbar draws only what can work', () => {
  it('has the author filter only when it is told there are two authors', async () => {
    const wrapper = toolbar({ authors: false });
    expect(wrapper.find('.c-gallery-toolbar__author').exists()).toBe(false);
    await wrapper.setProps({ authors: true });
    expect(wrapper.find('.c-gallery-toolbar__author').exists()).toBe(true);
  });

  it('wears the lost folder as an icon that asks to relocate on the PC', async () => {
    const wrapper = toolbar({ lost: true, canRelocate: true });
    await wrapper.get('[data-testid="gallery-lost"]').trigger('click');
    expect(wrapper.emitted('relocate')).toHaveLength(1);
  });

  it('asks for a step from an end icon of the size slider', async () => {
    const wrapper = toolbar();
    const slider = wrapper.findComponent(CSlider);
    slider.vm.$emit('nudge', 1);
    slider.vm.$emit('nudge', -1);
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('step')).toEqual([[1], [-1]]);
  });

  it('puts the search field in the heading’s place from the icon, focused, and Esc puts it away with its text', async () => {
    const wrapper = toolbar({
      'onUpdate:searching': (value: boolean) => wrapper.setProps({ searching: value }),
      'onUpdate:search': (value: string) => wrapper.setProps({ search: value }),
    });
    await wrapper.get('[data-testid="gallery-search-open"]').trigger('click');
    await wrapper.vm.$nextTick();
    const field = wrapper.get<HTMLInputElement>('[data-testid="gallery-search"]');
    expect(document.activeElement).toBe(field.element);
    expect(wrapper.find('.c-gallery-toolbar__title').exists()).toBe(false);
    // the icon is the one door: it is gone while the field is open
    expect(wrapper.find('[data-testid="gallery-search-open"]').exists()).toBe(false);

    await field.setValue('cat');
    await field.trigger('keydown', { key: 'Enter', code: 'Enter' });
    expect(wrapper.emitted('update:search')?.at(-1)).toEqual(['cat']);
    await field.trigger('keydown', { key: 'Escape', code: 'Escape' });
    expect(wrapper.emitted('update:search')?.at(-1)).toEqual(['']);
    expect(wrapper.emitted('update:searching')?.at(-1)).toEqual([false]);
    expect(wrapper.find('.c-gallery-toolbar__title').exists()).toBe(true);
  });
});
