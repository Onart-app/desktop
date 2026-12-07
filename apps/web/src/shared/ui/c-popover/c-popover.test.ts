import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h } from 'vue';

import CMenu from '../c-menu/index.vue';
import { toastSurface, toastSurfaceEdge } from '../c-toast-host/toasts.ts';
import CPopover from './index.vue';

import type { VueWrapper } from '@vue/test-utils';

const mounted: VueWrapper[] = [];

/** Mounts a popover and remembers it, so every test ends with it unmounted before the body is cleared. */
function mountPopover(options: Parameters<typeof mount>[1]): VueWrapper {
  const wrapper = mount(CPopover, options);
  mounted.push(wrapper);
  return wrapper;
}

afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    wrapper.unmount();
  }
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const find = (selector: string): HTMLElement | null =>
  document.body.querySelector<HTMLElement>(selector);
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

const SLOT = '<button class="inside" data-popover-initial>one</button><button>two</button>';

/** An anchor button in the body and a popover over it. */
function setup(props: Record<string, unknown> = {}): {
  anchor: HTMLButtonElement;
  wrapper: VueWrapper;
} {
  const anchor = document.createElement('button');
  document.body.append(anchor);
  const wrapper = mountPopover({
    attachTo: document.body,
    props: { anchor, label: 'Черга', open: true, ...props },
    slots: { default: SLOT },
  });
  return { anchor, wrapper };
}

const press = (key: string): void => {
  (document.activeElement ?? document.body).dispatchEvent(
    new KeyboardEvent('keydown', { key, code: key, bubbles: true }),
  );
};

describe('c-popover', () => {
  it('closes on Esc and gives focus back to the element that had it when it opened', async () => {
    const { wrapper, anchor } = setup({ open: false });
    anchor.focus();
    await wrapper.setProps({ open: true });
    await settle();
    expect(document.activeElement).toBe(find('.inside'));
    press('Escape');
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false]);
    expect(document.activeElement).toBe(anchor);
  });

  it('gives focus back to the frame, not the button, when a key opened it from the frame', async () => {
    const tile = document.createElement('div');
    tile.setAttribute('data-tile-key', 'a');
    tile.tabIndex = 0;
    document.body.append(tile);
    const { wrapper, anchor } = setup({ open: false });
    tile.focus();
    await wrapper.setProps({ open: true });
    await settle();
    press('Escape');
    expect(document.activeElement).toBe(tile);
    expect(document.activeElement).not.toBe(anchor);
  });

  it('falls back to the gallery tile, else the anchor, when nothing had focus', async () => {
    const { wrapper, anchor } = setup({ open: false });
    await wrapper.setProps({ open: true });
    await settle();
    press('Escape');
    expect(document.activeElement).toBe(anchor);
  });

  it('walks inside on Tab, comes round at the ends and stays open', async () => {
    const { wrapper } = setup();
    await settle();
    const [one, two] = [...document.body.querySelectorAll<HTMLElement>('.c-popover button')];
    expect(document.activeElement).toBe(one);
    press('Tab');
    expect(document.activeElement).toBe(two);
    press('Tab');
    expect(document.activeElement).toBe(one);
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }),
    );
    expect(document.activeElement).toBe(two);
    expect(wrapper.emitted('update:open')).toBeUndefined();
  });

  it('closes on a press outside, but not on its own anchor or inside', async () => {
    const { wrapper, anchor } = setup();
    await settle();

    anchor.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    find('.inside')?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(wrapper.emitted('update:open')).toBeUndefined();

    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false]);
  });

  it('keeps open on a press inside a menu opened from it: the menu hangs in the body, outside its panel', async () => {
    const { wrapper } = setup();
    await settle();
    const menu = mount(CMenu, {
      attachTo: document.body,
      props: { entries: [{ value: 'ram', label: 'У RAM' }], anchor: find('.inside'), open: true },
    });
    mounted.push(menu);
    await settle();
    find('.c-menu')?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(wrapper.emitted('update:open')).toBeUndefined();

    menu.unmount();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false]);
  });

  it('on the phone keeps open on a tap beside the sheet of a menu opened from it, which closes the menu alone', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { wrapper } = setup();
    await settle();
    const menu = mount(CMenu, {
      attachTo: document.body,
      props: { entries: [{ value: 'ram', label: 'У RAM' }], anchor: find('.inside'), open: true },
    });
    mounted.push(menu);
    await settle();
    const scrim = find('.c-menu__scrim');
    expect(scrim).not.toBeNull();
    scrim?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    scrim?.click();
    expect(wrapper.emitted('update:open')).toBeUndefined();
    expect(menu.emitted('update:open')?.at(-1)).toEqual([false]);
  });

  it('keeps open on a press on a control its `keep` selector names, and only then', async () => {
    const keeper = document.createElement('button');
    keeper.setAttribute('data-popover-keep', '');
    document.body.append(keeper);
    const { wrapper } = setup({ keep: '[data-popover-keep]' });
    await settle();
    keeper.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(wrapper.emitted('update:open')).toBeUndefined();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false]);
  });

  it('keeps open on a press inside the toasts, which are nobody’s layer', async () => {
    const host = document.createElement('div');
    host.setAttribute('data-toast-host', '');
    const undo = document.createElement('button');
    host.append(undo);
    document.body.append(host);
    const { wrapper } = setup();
    await settle();
    undo.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(wrapper.emitted('update:open')).toBeUndefined();
  });

  it('closes on a press on a marked control when no `keep` is given', async () => {
    const keeper = document.createElement('button');
    keeper.setAttribute('data-popover-keep', '');
    document.body.append(keeper);
    const { wrapper } = setup();
    await settle();
    keeper.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false]);
  });

  it('hands the slot a close that returns focus', async () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const wrapper = mountPopover({
      attachTo: document.body,
      props: { anchor, label: 'Черга', open: true },
      slots: {
        default: ({ close }: { close: () => void }) =>
          h('button', { class: 'x', onClick: close }, 'x'),
      },
    });
    await settle();
    find('.x')?.click();
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false]);
    expect(document.activeElement).toBe(anchor);
  });

  it('closes as a phone sheet on a tap on its scrim', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { wrapper } = setup();
    await settle();
    find('.c-popover__scrim')?.click();
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false]);
  });
});

describe('c-popover as a sheet and the toasts', () => {
  it('makes the open phone sheet the toasts’ surface, above its top edge, and gives it back when it closes', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { wrapper } = setup();
    await settle();
    expect(toastSurface.value).toBe(find('.c-popover_sheet'));
    expect(toastSurfaceEdge.value).toBe('above');

    await wrapper.setProps({ open: false });
    await settle();
    expect(toastSurface.value).toBeNull();
  });
});
